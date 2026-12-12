# Worklog — hostPath security hardening

## 2026-12-12 13:10 UTC — Jellyfin transcodes with QSV without privileged mode

A forced transcode on the phone started ffmpeg with the Intel GPU from the device plugin. The
player info showed:

```
Play method: Transcode
Video streams:
- 404p MPEG4 SDR (1.60 Mbps)
Audio streams:
- Russian - Dolby Digital - Mono
- English - Dolby Digital - Mono
- Japanese - Dolby Digital - Mono
```

Jellyfin logged:

```
[13:10:15] [INF] [21] MediaBrowser.MediaEncoding.Transcoding.TranscodeManager: /usr/lib/jellyfin-ffmpeg/ffmpeg -analyzeduration 200M -probesize 1G -f avi -init_hw_device vaapi=va:,vendor_id=0x8086,driver=iHD -init_hw_device qsv=qs@va -filter_hw_device qs -i file:"/media/downloads/completed/.../Kaze Tachinu ....avi" ... -codec:v:0 h264_qsv -preset veryfast ...
[13:10:14] [INF] [21] MediaBrowser.MediaEncoding.Transcoding.TranscodeManager: FFmpeg exited with code 0
```

Encoding runs on the GPU (`h264_qsv`); the XviD source is decoded in software, since Intel has
no hardware MPEG-4 Part 2 decoder. No errors after it. The earlier play on the TV was direct
play, so it did not test the GPU. Step 1 of the plan is done.

## 2026-12-12 13:03 UTC — #463 deployed: plugin Running, new Jellyfin pod took over

```
kube_node_status_allocatable{node="senaev-media", resource="gpu_intel_com_i915"} 3
intel-gpu-plugin-sgkwn  Running, restarts 0
jellyfin-6c6f6f4d6-z584z  Running, Ready, restarts 0   (old privileged jellyfin-dd6586949-d9w2w deleted)
deployment jellyfin: Available=MinimumReplicasAvailable, Progressing=NewReplicaSetAvailable
```

The deploy job still failed with `Deployment/senaev-com/jellyfin not ready. status: Failed,
message: Progress deadline exceeded`: the Deployment passed its 600 s deadline while the new pod
waited for the GPU after #442, and Helm read that status before the pod became Ready. It recovered
by itself; nothing to re-run. In the new pod the linuxserver init logged
`adding /dev/dri/renderD128 to group root with id 0`: the device is owned by gid 0 in the
container, so the Jellyfin user joined group `root` there (plan step 6).

## 2026-12-12 12:50 UTC — Docker Hub layers do not download on senaev-media: republish to ghcr.io

After #442 the plugin pod stayed in `ContainerCreating` (`Pulling image "intel/intel-gpu-plugin:0.37.3"`
for over 10 minutes). On the node:

```
registry 401 0.443265s
pull_exit=124
time="2026-12-12T12:49:02Z" level=fatal msg="pulling image: interrupted: context canceled"
```

The registry API answers, but a 5 MB image does not pull in 120 s. Intel publishes the plugin only
on Docker Hub, so #463 republishes it unchanged (pinned by digest) as
`ghcr.io/senaev/intel-gpu-plugin` through the normal CI image build. The old Jellyfin pod kept
serving meanwhile, because the new one could not get the GPU.

## 2026-12-12 12:32 UTC — senaev-media GPU facts, #442 merged

```
crw-rw---- 1 0  44 226,   0 Nov  4 11:09 card0
crw-rw---- 1 0 991 226, 128 Nov  4 11:09 renderD128
/sys/class/drm/card0/device driver=i915 vendor=0x8086 device=0x46d4
video:x:44:
render:x:991:
drwxr-xr-x 2 root root 4096 Nov  4 11:09 /var/lib/kubelet/device-plugins
kubelet.sock
/dev/sdb1 ext4 rw,relatime
```

The GPU uses `i915`, so Jellyfin requests `gpu.intel.com/i915`; the plugin can register with the
kubelet. `/mnt/sdb1` has no `nosuid,nodev` (plan step 6). The plugin values were dropped in review:
one GPU node, so the DaemonSet follows `jellyfin.vps` and is rendered with Jellyfin.

## 2026-12-10 18:00 UTC — Jellyfin first: GPU device plugin instead of privileged mode

Of the review findings, Jellyfin was the most direct path from the internet to root on a home
node (public, ffmpeg on downloaded files, privileged). It needed privileged mode only for
`/dev/dri`. Decision: Intel's GPU device plugin with `-shared-dev-num=3` (Unmanic and llm-server
can share the GPU later), Jellyfin with dropped capabilities except those its s6 init needs. The
rollout fails safe: without the GPU resource the new pod stays Pending and the old one serves.
