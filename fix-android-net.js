const os = require("os");
const dns = require("dns");
const https = require("https");

if (typeof dns.setDefaultResultOrder === "function") {
  dns.setDefaultResultOrder("ipv4first");
}

const origInterfaces = os.networkInterfaces;
os.networkInterfaces = function () {
  try {
    return origInterfaces.apply(this, arguments);
  } catch {
    return {
      lo: [
        {
          address: "127.0.0.1",
          netmask: "255.0.0.0",
          family: "IPv4",
          mac: "00:00:00:00:00:00",
          internal: true,
          cidr: "127.0.0.1/8",
        },
      ],
    };
  }
};

const dohCache = new Map();

function resolveViaDoH(hostname, cb) {
  const cached = dohCache.get(hostname);
  if (cached && cached.expires > Date.now()) {
    return cb(null, cached.ips);
  }
  const req = https.get(
    `https://1.1.1.1/dns-query?name=${encodeURIComponent(hostname)}&type=A`,
    { headers: { Accept: "application/dns-json" }, timeout: 5000 },
    (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => {
        try {
          const json = JSON.parse(body);
          const ips = (json.Answer || [])
            .filter((a) => a.type === 1 && a.data)
            .map((a) => a.data);
          if (ips.length > 0) {
            dohCache.set(hostname, { ips, expires: Date.now() + 300000 });
            return cb(null, ips);
          }
          cb(new Error(`DoH NXDOMAIN for ${hostname}`));
        } catch (err) {
          cb(err);
        }
      });
    }
  );
  req.on("timeout", () => req.destroy(new Error("DoH timeout")));
  req.on("error", cb);
}

const origLookup = dns.lookup;
dns.lookup = function (hostname, options, callback) {
  if (typeof options === "function") {
    callback = options;
    options = {};
  }
  const opts = typeof options === "number" ? { family: options } : options || {};
  return origLookup.call(dns, hostname, options, (err, address, family) => {
    if (
      !err ||
      !hostname ||
      hostname === "localhost" ||
      /^\d+\.\d+\.\d+\.\d+$/.test(hostname)
    ) {
      return callback(err, address, family);
    }
    resolveViaDoH(hostname, (dohErr, ips) => {
      if (dohErr || !ips || ips.length === 0) {
        return callback(err, address, family);
      }
      if (opts.all) {
        return callback(
          null,
          ips.map((ip) => ({ address: ip, family: 4 }))
        );
      }
      return callback(null, ips[0], 4);
    });
  });
};
