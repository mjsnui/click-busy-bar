# Click for BUSY Bar

A metronome with tap tempo and adjustable beat patterns for BUSY Bar.

![LCD front display at 120 BPM and four beats](screenshots/front-lcd-@3.png) ![Neutral front display at 140 BPM and three beats](screenshots/front-neutral-@3.png)

[More screenshots](screenshots/)

## Install

Connect the BUSY Bar over USB. Open the [local web interface](http://10.0.4.20), go to **Apps**, and upload `dist/app.alex.metronome.tgz`. Select **Install app**, then open **Click** from the Apps menu. The package requires API 27.14.0, available in BUSY Bar firmware 1.3.1.

## Controls

| Control | Action |
| --- | --- |
| Start | Start or stop playback. Each start begins on beat one. |
| Press the wheel | Cycle through BPM, Beats, and Rhythm. The front marker points to the selected value. |
| Turn the wheel | Change the selected value independently. Choose 30–252 BPM, 1–10 beats, or 1–3 clicks per beat. |
| Hold the wheel | Open or close tap tempo. Press the wheel twice or more in time to set BPM. |
| Hold Start | Mute or unmute the click. |
| Back | Close tap tempo or exit the app. |

Both displays show the number of main beats in the cycle. The front shows **1x**, **2x**, or **3x** clicks per beat. BPM and tap tempo follow the main beats. The first beat is accented. Click opens paused and remembers the click mute state.

## Setup

Choose **Setup** under **Click** in the BUSY Bar Apps menu, or edit the settings in the Bar’s web interface.

| Setting | Effect |
| --- | --- |
| Volume | **System** uses the Bar’s current speaker volume. Choose a percentage from 0–100% in 5% steps to set the Bar’s system volume each time Click starts. The chosen volume stays in effect after you exit. Hold Start to mute or unmute just the click. |
| BPM | Sets the starting tempo, from 30–252 BPM. |
| Time signature | Sets the starting beat count and rhythm. 6/8, 9/8, and 12/8 start with two, three, or four dotted-quarter pulses per bar and three eighth-note clicks per pulse. Other presets start with one click per written beat unit. |
| Colour scheme | Sets the front display to Neutral, LCD, or Earthy. |

Setup presets apply each time you start Click. Wheel edits change the current session.

## Build

Use Node.js 24 and npm.

```sh
npm ci
npm run typecheck
npm run build
npm run app:install
npm run app:run
```

The last two commands target the physical Bar over USB. For the [BUSY Bar Emulator](https://github.com/busy-app/busybar-emulator), append `-- --addr 127.0.0.1:8640` to each command. Use `npm run assets` with Python 3 and ImageMagick to regenerate the pixel artwork and sounds.

## License

Click is available under the [MIT License](LICENSE).
