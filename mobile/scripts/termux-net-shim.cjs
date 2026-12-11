const os = require('node:os');
const orig = os.networkInterfaces.bind(os);
os.networkInterfaces = function safeNetworkInterfaces() {
  try {
    return orig();
  } catch {
    return {
      lo: [
        {
          address: '127.0.0.1',
          netmask: '255.0.0.0',
          family: 'IPv4',
          mac: '00:00:00:00:00:00',
          internal: true,
          cidr: '127.0.0.1/8',
        },
      ],
    };
  }
};
