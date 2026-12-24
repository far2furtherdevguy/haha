// after `cap add android`: landscape + fullscreen
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
const edit = (path, from, to) => {
  const s = readFileSync(path, "utf8");
  if (!from.test(s)) throw new Error("pattern not found in " + path);
  writeFileSync(path, s.replace(from, to));
};
const main = "android/app/src/main/";
edit(main + "AndroidManifest.xml", /<activity\b/, '<activity\n            android:screenOrientation="sensorLandscape"');
writeFileSync(main + "java/org/neondrift/racer/MainActivity.java", `package org.neondrift.racer;

import android.os.Bundle;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LanPlugin.class);
        super.onCreate(savedInstanceState);
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus) return;
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        c.hide(WindowInsetsCompat.Type.systemBars());
    }
}
`);
for (const f of ["LanCore.java", "LanPlugin.java"]) copyFileSync("native/" + f, main + "java/org/neondrift/racer/" + f);
edit(main + "AndroidManifest.xml", /<application\b/, `<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.CHANGE_WIFI_MULTICAST_STATE" />

    <application`);
console.log("android project patched");
