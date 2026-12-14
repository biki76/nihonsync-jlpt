const {
  withAndroidManifest,
  withGradleProperties,
  withMainActivity,
} = require('@expo/config-plugins');

const EXPECTED_SHA256 =
  '68EA29BBC5734DFE881827868BE1565076D0B58BD86264E338259DE083BCB7CB';

function withHardenedManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (app && app.$) {
      app.$['android:allowBackup'] = 'false';
      app.$['android:usesCleartextTraffic'] = 'false';
    }
    return cfg;
  });
}

function withHardenedGradle(config) {
  return withGradleProperties(config, (cfg) => {
    const props = [
      { key: 'android.enableProguardInReleaseBuilds', value: 'true' },
      { key: 'android.enableShrinkResourcesInReleaseBuilds', value: 'true' },
    ];
    for (const { key, value } of props) {
      const existing = cfg.modResults.find(
        (item) => item.type === 'property' && item.key === key
      );
      if (existing) {
        existing.value = value;
      } else {
        cfg.modResults.push({ type: 'property', key, value });
      }
    }
    return cfg;
  });
}

function withHardenedMainActivity(config) {
  return withMainActivity(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (cfg.modResults.language !== 'kt' || src.includes('verifyReleaseIntegrity')) {
      return cfg;
    }

    const imports = [
      'import android.content.pm.PackageManager',
      'import android.os.Build',
      'import android.view.WindowManager',
      'import java.security.MessageDigest',
    ];
    for (const imp of imports) {
      if (!src.includes(imp)) {
        src = src.replace(/(^package [^\n]+\n)/, `$1${imp}\n`);
      }
    }

    src = src.replace(
      /(super\.onCreate\([^\n]*\))/,
      `$1\n    window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)\n    verifyReleaseIntegrity()`
    );

    const helper = `
  private fun verifyReleaseIntegrity() {
    if (BuildConfig.DEBUG) return
    try {
      val expected = "${EXPECTED_SHA256}"
      val sigs = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        val info = packageManager.getPackageInfo(packageName, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo
        if (info == null) emptyArray()
        else if (info.hasMultipleSigners()) info.apkContentsSigners
        else info.signingCertificateHistory
      } else {
        @Suppress("DEPRECATION")
        packageManager.getPackageInfo(packageName, PackageManager.GET_SIGNATURES).signatures ?: emptyArray()
      }
      val matched = sigs.any { sig ->
        val digest = MessageDigest.getInstance("SHA-256").digest(sig.toByteArray())
        digest.joinToString("") { "%02X".format(it) } == expected
      }
      if (!matched) {
        finishAffinity()
        android.os.Process.killProcess(android.os.Process.myPid())
      }
    } catch (_: Throwable) {
      finishAffinity()
      android.os.Process.killProcess(android.os.Process.myPid())
    }
  }
}
`;

    const lastBrace = src.lastIndexOf('}');
    if (lastBrace !== -1) {
      src = src.slice(0, lastBrace) + helper;
    }

    cfg.modResults.contents = src;
    return cfg;
  });
}

module.exports = function withAndroidHardening(config) {
  config = withHardenedManifest(config);
  config = withHardenedGradle(config);
  config = withHardenedMainActivity(config);
  return config;
};
