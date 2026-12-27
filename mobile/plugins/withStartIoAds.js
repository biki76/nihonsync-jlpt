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
    manifest.$ = manifest.$ || {};
    manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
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

      // Prevent Start.io auto-init & built-in green privacy popup on launch
      app.provider = app.provider || [];
      if (!app.provider.some((pr) => pr.$?.['android:name'] === 'com.startapp.sdk.adsbase.StartAppInitProvider')) {
        app.provider.push({
          $: {
            'android:name': 'com.startapp.sdk.adsbase.StartAppInitProvider',
            'android:authorities': '${applicationId}.startappinitprovider',
            'tools:node': 'remove',
          },
        });
      }
      app.activity = app.activity || [];
      if (!app.activity.some((ac) => ac.$?.['android:name'] === 'com.startapp.sdk.adsbase.consent.ConsentActivity')) {
        app.activity.push({
          $: {
            'android:name': 'com.startapp.sdk.adsbase.consent.ConsentActivity',
            'tools:node': 'remove',
          },
        });
      }
    }
    return cfg;
  });
}

function withStartIoNativeBridge(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const platformRoot = cfg.modRequest.platformProjectRoot;
      const dir = path.join(platformRoot, 'app/src/main/java', PKG_PATH);
      fs.mkdirSync(dir, { recursive: true });

      // Keep Start.io SDK & React Native bridge intact under R8/ProGuard
      const proguardPath = path.join(platformRoot, 'app/proguard-rules.pro');
      const keepBlock = `
# NihonSync Start.io Ads & RN Bridge
-keep class ${PKG_NAME}.StartIoAdsModule { *; }
-keep class ${PKG_NAME}.StartIoAdsPackage { *; }
-keep class com.startapp.** { *; }
-keepattributes Exceptions, InnerClasses, Signature, Deprecated, SourceFile, LineNumberTable, *Annotation*, EnclosingMethod
-dontwarn com.startapp.**
`;
      const existingPg = fs.existsSync(proguardPath) ? fs.readFileSync(proguardPath, 'utf8') : '';
      if (!existingPg.includes('StartIoAdsModule')) {
        fs.writeFileSync(proguardPath, existingPg + '\n' + keepBlock, 'utf8');
      }

      const moduleKt = `package ${PKG_NAME}

import android.os.Handler
import android.os.Looper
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

  private var sdkInitialized = false
  private var preloadedRewarded: StartAppAd? = null
  private var rewardedReady = false

  override fun getName(): String = "StartIoAds"

  private fun ensureInit() {
    if (sdkInitialized) return
    try {
      StartAppSDK.initParams(reactApplicationContext, "${STARTIO_APP_ID}")
        .setReturnAdsEnabled(false)
        .init()
      StartAppAd.disableSplash()
      sdkInitialized = true
    } catch (_: Throwable) {
    }
  }

  private fun preloadRewarded() {
    ensureInit()
    val ctx = reactApplicationContext
    Handler(Looper.getMainLooper()).post {
      try {
        val ad = StartAppAd(ctx)
        preloadedRewarded = ad
        rewardedReady = false
        ad.loadAd(StartAppAd.AdMode.REWARDED_VIDEO, object : AdEventListener {
          override fun onReceiveAd(a: Ad) {
            rewardedReady = true
          }
          override fun onFailedToReceiveAd(a: Ad?) {
            rewardedReady = false
          }
        })
      } catch (_: Throwable) {
        rewardedReady = false
      }
    }
  }

  @ReactMethod
  fun setConsent(granted: Boolean) {
    ensureInit()
    StartAppSDK.setUserConsent(
      reactApplicationContext,
      "pas",
      System.currentTimeMillis(),
      granted
    )
    preloadRewarded()
  }

  @ReactMethod
  fun showInterstitial() {
    ensureInit()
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
    ensureInit()
    val activity = reactApplicationContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "Unable to open video ad right now.")
      return
    }
    activity.runOnUiThread {
      var settled = false
      var rewarded = false
      val mainHandler = Handler(Looper.getMainLooper())
      val timeoutRunnable = Runnable {
        if (!settled) {
          settled = true
          promise.reject("AD_TIMEOUT", "Video ad timed out. Please try again.")
        }
      }
      mainHandler.postDelayed(timeoutRunnable, 15000L)

      fun finishResolve(value: Boolean) {
        mainHandler.removeCallbacks(timeoutRunnable)
        if (!settled) {
          settled = true
          promise.resolve(value)
        }
        preloadRewarded()
      }

      fun finishReject(code: String, msg: String) {
        mainHandler.removeCallbacks(timeoutRunnable)
        if (!settled) {
          settled = true
          promise.reject(code, msg)
        }
        preloadRewarded()
      }

      val displayListener = object : AdDisplayListener {
        override fun adHidden(ad: Ad?) = finishResolve(rewarded)
        override fun adDisplayed(ad: Ad?) {
          mainHandler.removeCallbacks(timeoutRunnable)
        }
        override fun adClicked(ad: Ad?) {}
        override fun adNotDisplayed(ad: Ad?) {
          val reason = ad?.errorMessage?.takeIf { it.isNotBlank() } ?: "Try again."
          finishReject("AD_NOT_DISPLAYED", "Video ad could not be displayed ($reason)")
        }
      }

      try {
        val cached = preloadedRewarded
        if (cached != null && rewardedReady) {
          preloadedRewarded = null
          rewardedReady = false
          cached.setVideoListener { rewarded = true }
          cached.showAd(displayListener)
          return@runOnUiThread
        }

        val rewardedAd = StartAppAd(activity)
        rewardedAd.setVideoListener { rewarded = true }
        rewardedAd.loadAd(StartAppAd.AdMode.REWARDED_VIDEO, object : AdEventListener {
          override fun onReceiveAd(ad: Ad) {
            if (settled) return
            rewardedAd.showAd(displayListener)
          }
          override fun onFailedToReceiveAd(ad: Ad?) {
            val detail = ad?.errorMessage?.takeIf { it.isNotBlank() }
            val msg = if (detail != null) {
              "No video ad available ($detail). Please try again shortly."
            } else {
              "No video ad available right now. Please try again in a moment."
            }
            finishReject("AD_LOAD_FAILED", msg)
          }
        })
      } catch (e: Throwable) {
        finishReject("AD_ERROR", e.message ?: "Unable to load video ad.")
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
