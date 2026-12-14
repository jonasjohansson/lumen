# Lumen Studio

A small in-browser tool for making Lumen Project social media images and videos, live at
**https://lumen.lumenproject.se**.

Upload an artist photo or video clip, set the top-left (`LUMEN PROJECT //`) and bottom-left
text (artist name, venue, date), then download every format at once. Everything runs in the
browser: nothing is uploaded anywhere.

- Formats (sizes as of October 2026): Instagram post 3:4 1080×1440 (matches the 3:4 profile
  grid, no cropping), feed post 4:5 1080×1350 (Instagram and Facebook), square 1080×1080,
  story/reel 1080×1920 (text kept inside the story safe zone), Facebook event 1920×1005,
  link preview 1200×630, 16:9 1920×1080.
- Export resolution: 1080 (standard), 1440 (Instagram's maximum upload width, the default;
  also wider than an iPhone Pro Max screen), 2160 or 3240. A card says when the photo is
  smaller than the export and has to be upscaled.
- Desktop tool, made to fit one window with no scrollbars: the panel holds the image or video,
  the two texts, colour, formats and Download; type, image and export settings sit behind
  "More settings". The chosen formats are laid out at one shared height, as large as the window
  allows (`layout()` in app.js).
- Drop an image or a video anywhere, including onto a preview; each format has its own crop:
  drag to move, scroll or pinch to zoom, double-click to reset.
- **Video** (MP4, MOV, WebM): the clip plays muted in the previews; Download makes one MP4 per
  format (H.264, full length, zipped when there are several). Every MP4 stays inside Meta's
  Instagram video spec, so each format uploads as a post, story or reel: at most 1920 px wide
  (video exports stop at the 1440 setting, 2160 and 3240 are for images; FB event and Wide 16:9
  cap at 1920), a constant frame rate at the clip's own rate within 23–60 fps (slow motion is
  halved, a slow clip doubled), a bitrate around 4 to 11 Mbps (under the 25 Mbps limit), no
  edit lists, moov at the front. "Keep sound" (on by default) re-encodes the audio as AAC,
  48 kHz stereo at 128 kbps; it starts 44 ms late in Chrome on a Mac (the AAC encoder's
  priming, kept off an edit list). Untick it for a silent MP4. A clip under 3 seconds or over 60 gets a note.
  Phone clips are turned upright. Dimensions are even, so the Facebook event is 1920×1006.
  The conversion uses [Mediabunny](https://mediabunny.dev) over WebCodecs, loaded from jsDelivr on
  the first video export; it needs a current Chrome, Edge, Safari or Firefox. Brightness and
  contrast apply to the video too.
- Type is DIN 2014 (the lumenproject.se typeface, from the Adobe Fonts web project "lumen",
  kit `iat0htw`) at the size and margins measured from the
  Instagram posts; size, margin, weight and colour are adjustable.
- Text settings are remembered in the browser (Reset restores the defaults); the image is not.

## Develop

No build step. Serve the folder and open it:

```sh
python3 -m http.server 8000
```

## Deploy

GitHub Pages from `main` (root). Custom domain `lumen.lumenproject.se` via `CNAME`;
DNS is a Cloudflare `CNAME lumen → jonasjohansson.github.io` (DNS only).
