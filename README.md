# Neon Drift (Three.js + Capacitor)

## Get the APK
1. Put these files in a GitHub repo (keep the `.github` folder). Delete the old Python files first.
2. Actions tab -> *Build Android APK* -> download **NeonDrift-apk**, unzip, install `NeonDrift.apk`.
   Uninstall the old NeonDrift first (different signing key).
3. The **screenshots** artifact shows the game running in a browser.

## Controls
Left/right on the left thumb; GAS, BRAKE (hold when stopped to reverse), NITRO and DRIFT on the right.
The car holds its line unless you press DRIFT.
Settings -> Controls switches back to drag steering. Keyboard: arrows/WASD, space, shift (nitro), C, R, P.

## Cars and tuning
Garage: each of the 7 cars has its own Top speed, Acceleration, Grip and Brakes. Tune by moving points:
lower one stat to raise another, at most 2 up or down from the default.

## On the track
Ramps, red/white road blocks (yellow arrows point to the open side) and blue boost pads.
Catch-up (rubber banding) can be turned off in Settings, or by the host in multiplayer.

## Multiplayer (same Wi-Fi or hotspot, up to 6 phones)
One phone taps HOST; the others tap JOIN, pick it (or type its address) and tap READY.
Everyone needs the same version of the app. No AI cars in multiplayer.

## Play on a computer
`npm install && npm start` (multiplayer needs the Android app)
