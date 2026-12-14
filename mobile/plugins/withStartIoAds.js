const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');

const STARTIO_APP_ID = '211773359';
const PKG_NAME = 'com.nihonsync.jlpt';
const PKG_PATH = 'com/nihonsync/jlpt';

function withStartIoGradle(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes('com.startapp:inapp-sdk')) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /dependencies\s*\{/,
        `dependencies {\n    implementation 'com.startapp:inapp-sdk:5.+'`
      );
    }
    return cfg;
  });
}

function withStartIoManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest['uses-permission'] = manifest['uses-permission'] || [];
    const adIdPerm = 'com.google.android.gms.permission.AD_ID';
    if (!manifest['uses-permission'].some((p) => p.$?.['android:name'] === adIdPerm)) {
      manifest['uses-permission'].push({ $: { 'android:name': adIdPerm } });
    }

    const app = manifest.application?.[0];
    if (app) {
      app['meta-data'] = app['meta-data'] || [];
      const metas = [
        { name: 'com.startapp.sdk.APPLICATION_ID', value: STARTIO_APP_ID },
        { name: 'com.startapp.sdk.RETURN_ADS_ENABLED', value: 'false' },
      ];
      for (const m of metas) {
        const existing = app['meta-data'].find((x) => x.$?.['android:name'] === m.name);
        if (existing) {
          existing.$['android:value'] = m.value;
        } else {
          app['meta-data'].push({ $: { 'android:name': m.name, 'android:value': m.value } });
        }
      }
    }
    return cfg;
  });
}

function withStartIoNativeBridge(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/java', PKG_PATH);
      fs.mkdirSync(dir, { recursive: true });

      const moduleKt = `package ${PKG_NAME}

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.startapp.sdk.adsbase.Ad
import com.startapp.sdk.adsbase.StartAppAd
import com.startapp.sdk.adsbase.StartAppSDK
import com.startapp.sdk.adsbase.adlisteners.AdDisplayListener
import com.startapp.sdk.adsbase.adlisteners.AdEventListener

class StartIoAdsModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "StartIoAds"

  @ReactMethod
  fun setConsent(granted: Boolean) {
    StartAppSDK.setUserConsent(
      reactApplicationContext,
      "pas",
      System.currentTimeMillis(),
      granted
    )
  }

  @ReactMethod
  fun showInterstitial() {
    val activity = reactApplicationContext.currentActivity ?: return
    activity.runOnUiThread {
      try {
        StartAppAd.showAd(activity)
      } catch (_: Throwable) {
      }
    }
  }

  @ReactMethod
  fun showRewardedVideo(promise: Promise) {
    val activity = reactApplicationContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "Unable to open video ad right now.")
      return
    }
    activity.runOnUiThread {
      var settled = false
      var rewarded = false
      try {
        val rewardedAd = StartAppAd(activity)
        rewardedAd.setVideoListener {
          rewarded = true
        }
        rewardedAd.loadAd(StartAppAd.AdMode.REWARDED_VIDEO, object : AdEventListener {
          override fun onReceiveAd(ad: Ad) {
            rewardedAd.showAd(object : AdDisplayListener {
              override fun adHidden(ad: Ad?) {
                if (!settled) {
                  settled = true
                  promise.resolve(rewarded)
                }
              }
              override fun adDisplayed(ad: Ad?) {}
              override fun adClicked(ad: Ad?) {}
              override fun adNotDisplayed(ad: Ad?) {
                if (!settled) {
                  settled = true
                  promise.reject("AD_NOT_DISPLAYED", "Video ad could not be displayed. Try again.")
                }
              }
            })
          }
          override fun onFailedToReceiveAd(ad: Ad?) {
            if (!settled) {
              settled = true
              promise.reject("AD_LOAD_FAILED", "No video ad available right now. Please try again in a moment.")
            }
          }
        })
      } catch (e: Throwable) {
        if (!settled) {
          settled = true
          promise.reject("AD_ERROR", e.message ?: "Unable to load video ad.")
        }
      }
    }
  }
}
`;

      const packageKt = `package ${PKG_NAME}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class StartIoAdsPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(StartIoAdsModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;

      fs.writeFileSync(path.join(dir, 'StartIoAdsModule.kt'), moduleKt, 'utf8');
      fs.writeFileSync(path.join(dir, 'StartIoAdsPackage.kt'), packageKt, 'utf8');
      return cfg;
    },
  ]);
}

function withStartIoMainApplication(config) {
  return withMainApplication(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (cfg.modResults.language === 'kt' && !src.includes('StartIoAdsPackage()')) {
      src = src.replace(
        /PackageList\(this\)\.packages\.apply\s*\{/,
        `PackageList(this).packages.apply {\n            add(StartIoAdsPackage())`
      );
      cfg.modResults.contents = src;
    }
    return cfg;
  });
}

module.exports = function withStartIoAds(config) {
  config = withStartIoGradle(config);
  config = withStartIoManifest(config);
  config = withStartIoNativeBridge(config);
  config = withStartIoMainApplication(config);
  return config;
};
