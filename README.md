# Universal Downloader

Paste a link, save the video or audio. A clean, Home Screen–ready page for [yt-dlp](https://github.com/yt-dlp/yt-dlp), with 69 major platforms listed and more than a thousand other sites supported.

## Put it on GitHub Pages

1. In this repository, open **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**, then `main` and `/ (root)`, and save.

After a minute or so the page is at <https://angel-eyes-net.github.io/Universal-Downloader/>.

GitHub Pages can't run programs, so on its own the page builds a yt-dlp command for you to copy. For real one-tap downloads, run the helper.

## Run the helper

You need Python 3.10 or later and [ffmpeg](https://ffmpeg.org/download.html). YouTube also needs [Deno](https://deno.com) or a recent Node.js.

```sh
pip install -U "yt-dlp[default]"
python server.py
```

It prints two links, one for the computer and one for your phone. Open the phone link while on the same Wi-Fi, then add it to your Home Screen. The computer has to be on, with the helper running, for downloads to work.

- **From the GitHub Pages copy:** tap **Connect** and paste the `localhost` link. This works on the computer running the helper, in browsers that allow it (Safari doesn't). Browsers block secure pages from reaching plain `http` addresses on your network, so on a phone use the helper's own link.
- **Sites that need sign-in** (often Instagram, Facebook, Reddit, Vimeo, Patreon): `python server.py --cookies-from-browser firefox`
- **Only this computer:** `python server.py --local-only`
- **A site stopped working:** sites change often, so run the `pip` command again to update.

The link contains a private key, so don't share it, and don't expose the helper to the internet. Files are deleted an hour after they finish or when the helper stops. To get a new key, delete `~/.universal-downloader-key`.

## Not supported

yt-dlp has no support for Threads or Mastodon, and can't download from services with copy protection, such as Spotify and Netflix.

Only download what you own or have permission to save. Not affiliated with any platform shown. Logo shapes come from [Simple Icons](https://simpleicons.org) (CC0); names and logos belong to their owners.
