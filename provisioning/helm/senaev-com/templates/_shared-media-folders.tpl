{{/* The media folders that Filebrowser and WebDAV share under /data: only these, never the
whole media disk, which also holds the config of the other services. qBittorrent creates them,
so `type: Directory` makes the pod wait instead of creating an empty folder on a wrong path.
converted-for-mobile is also inside downloads; it has its own entry to be found quickly. */}}
{{- define "senaev-com.sharedMediaFolders.volumes" -}}
{{- $qbittorrent := printf "%s/%s" .Values.global.mediaServerStoragePath .Values.qbittorrent.volumePath }}
- name: media-downloads
  hostPath:
    # The same folder as the downloads volume of qbittorrent.yaml.
    path: {{ $qbittorrent }}/downloads
    type: Directory
- name: media-never-remove
  hostPath:
    path: {{ $qbittorrent }}{{ .Values.qbittorrent.paths.neverRemove }}
    type: Directory
- name: media-converted-for-mobile
  hostPath:
    path: {{ $qbittorrent }}{{ .Values.qbittorrent.paths.convertedForMobile }}
    type: Directory
{{- end -}}

{{- define "senaev-com.sharedMediaFolders.volumeMounts" -}}
- name: media-downloads
  mountPath: /data/downloads
- name: media-never-remove
  mountPath: /data/never_remove
- name: media-converted-for-mobile
  mountPath: /data/converted-for-mobile
{{- end -}}
