{{- define "senaev-com.llmWorkspace.workspace" -}}
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ printf "%s-instructions" .Values.name }}
  namespace: {{ .Release.Namespace }}
data:
  AGENTS.md: |
{{ .Files.Get (printf "%s/AGENTS.md" .Values.instructionsPath) | required "Missing workspace AGENTS.md" | indent 4 }}
  CLAUDE.md: |
{{ .Files.Get (printf "%s/CLAUDE.md" .Values.instructionsPath) | required "Missing workspace CLAUDE.md" | indent 4 }}
{{- if .Values.git }}
---
{{ include "senaev-com.llmWorkspace.llmSecrets.configMap" . }}
{{- end }}
{{- end -}}

{{/* Reloader annotations of an agent pod: .secrets, and the ConfigMaps of the instructions,
.configMaps and, with git, llm-secrets. .context is the workspace context. */}}
{{- define "senaev-com.llmWorkspace.reloadAnnotations" -}}
{{- $name := .context.Values.name }}
{{- $configMaps := concat (list (printf "%s-instructions" $name)) (.configMaps | default list) }}
{{- if .context.Values.git }}
{{- $configMaps = append $configMaps (printf "%s-llm-secrets" $name) }}
{{- end }}
secret.reloader.stakater.com/reload: {{ .secrets | join "," | quote }}
configmap.reloader.stakater.com/reload: {{ $configMaps | join "," | quote }}
{{- end -}}

{{/* Env of an agent container: the git author and the llm-secrets placeholders. Empty without git. */}}
{{- define "senaev-com.llmWorkspace.gitEnv" -}}
{{- if .Values.git }}
- name: GIT_AUTHOR_NAME
  value: {{ .Values.git.name | quote }}
- name: GIT_AUTHOR_EMAIL
  value: {{ .Values.git.email | quote }}
- name: GIT_COMMITTER_NAME
  value: {{ .Values.git.name | quote }}
- name: GIT_COMMITTER_EMAIL
  value: {{ .Values.git.email | quote }}
{{ include "senaev-com.llmWorkspace.llmSecrets.env" . }}
{{- end }}
{{- end -}}

{{/* Mounts of an agent container: /code, the workspace /AGENTS.md (and /CLAUDE.md with .claudeMd),
and, with .gitTools and git, the gh wrapper, the git config and the CA bundle of llm-secrets. */}}
{{- define "senaev-com.llmWorkspace.agentVolumeMounts" -}}
- name: code
  mountPath: /code
- name: instructions
  mountPath: /AGENTS.md
  subPath: AGENTS.md
  readOnly: true
{{- if .claudeMd }}
- name: instructions
  mountPath: /CLAUDE.md
  subPath: CLAUDE.md
  readOnly: true
{{- end }}
{{- if and .gitTools .context.Values.git }}
{{ include "senaev-com.llmWorkspace.llmSecrets.volumeMounts" .context }}
{{- end }}
{{- end -}}

{{/* Volumes of an agent pod. /code is a folder on the node of the workspace, shared by its pods
through the workspace node selector. */}}
{{- define "senaev-com.llmWorkspace.agentVolumes" -}}
- name: code
  hostPath:
    path: {{ printf "%s/volumes/%s-code" .Values.global.clusterRootPath .Values.name }}
    type: DirectoryOrCreate
- name: instructions
  configMap:
    name: {{ printf "%s-instructions" .Values.name }}
{{ include "senaev-com.llmWorkspace.llmSecrets.volumes" . }}
{{- end -}}
