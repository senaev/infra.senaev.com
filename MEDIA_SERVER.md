# senaev.com media server

## How to use

Desktop:

- use Jellyfin web interface
- or download files via WebDAV.

Android:

- [File Manager](https://play.google.com/store/apps/details?id=com.alphainventor.filemanager) is perfect for copying files from WebDAV server (converted-for-mobile) to local folder before the flight

## Services

After deploying main cluster, you have to set up components of the media server

### Jellyfin

Login https://jellyfin.senaev.com/

Dashboard → Playback → Transcoding, then Save:

- Hardware acceleration: Intel QuickSync (QSV)
- Enable hardware decoding for: H264, HEVC, HEVC 10bit, VP9, VP9 10bit. Select only the codecs that
  the GPU can decode: with an unsupported one, playback can fail.
- Enable hardware encoding ✅
- Enable Tone mapping ✅ (converts HDR to SDR; without it, the colors can look washed out)

The settings are for the whole server and are stored in `/config`, so they survive a restart. Without
HEVC 10bit, a 4K HDR film is decoded on the CPU, which can be too slow for playback. To check, play
such a film: the `ffmpeg` command in the Jellyfin logs must have `-hwaccel`.

Jellyfin is not privileged: it gets the GPU as the resource `gpu.intel.com/i915` from the Intel
GPU device plugin (`provisioning/helm/senaev-com/templates/intel-gpu-plugin.yaml`). If the pod is
`Pending` with `Insufficient gpu.intel.com/i915`, check that the plugin pod runs on the node and
that the node's GPU driver is `i915` (with `xe`, the resource is `gpu.intel.com/xe`).

Add two libraries as "Home Videos and Photos" (to preserve folder structure):

- /media/downloads/completed
- /media/never_remove

### Qbittorrent

Login on the page https://qbittorrent.senaev.com/ with password from Qbittorrent output

```shell
ssh $control_plane_user@$control_plane_ip "kubectl -n senaev-com logs deploy/qbittorrent | grep password"
```

### WebDAV

https://webdav.senaev.ru/

### Filebrowser

https://filebrowser.senaev.com/

WebDAV and Filebrowser show the media folder `/mnt/sdb1/media`: `downloads` (with
`converted-for-mobile` inside) and `never_remove`, and a move between them works. They do not see
the rest of the media disk, which holds the config of the services
(`provisioning/helm/senaev-com/templates/_media.tpl`).

### Unmanic

https://unmanic.senaev.com/

Settings → Plugins → INSTALL PLUGIN FROM FILE → `./unmanic-plugins`:

- `Ignore video files under size`: https://github.com/Unmanic/plugin.ignore_under_size/releases
- `Mover v2`: https://github.com/Unmanic/plugin.mover2/releases
- `Transcode Video Files`: https://github.com/Unmanic/plugin.video_transcoder/releases
- `Audio Encoder AAC`: https://github.com/Unmanic/plugin.encoder_audio_aac/releases

Settings → Library → Libraries → and configure default library:

- Name: `Convert files to mobile format`
- Library path: `/downloads/complete`
- Configure Library for receiving remote files only ❌
- Enable library scanner for this library ✅
- Enable file monitor for this library ✅
- Plugins → ➕ → Add all plugins

Settings → Workers → Worker groups → ➕

- Group name: `Worker group`
- Worker count: `1`

### Prowlarr

https://prowlarr.senaev.ru/
