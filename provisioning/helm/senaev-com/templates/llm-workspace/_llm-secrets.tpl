{{/* The API keys of .agent (connectors and speech-to-text): a list of { vaultKey, url }. */}}
{{- define "senaev-com.llmWorkspace.llmSecrets.apiKeys" -}}
{{- $keys := list }}
{{- range $name, $connector := .connectors }}
{{- $keys = append $keys (dict "vaultKey" $connector.apiKeyVaultKey "url" $connector.baseUrl) }}
{{- end }}
{{- with .speechToText }}
{{- $keys = append $keys (dict "vaultKey" .apiKeyVaultKey "url" .baseUrl) }}
{{- end }}
{{- toJson $keys }}
{{- end -}}

{{/* .url through the sidecar, which adds the API key: http://127.0.0.1:<port>/forward/<host><path>. */}}
{{- define "senaev-com.llmWorkspace.llmSecrets.localUrl" -}}
{{- $url := urlParse .url }}
{{- printf "http://127.0.0.1:%v/forward/%s%s" .context.Values.llmSecrets.port $url.host $url.path }}
{{- end -}}

{{/* .agent is optional: with it the sidecar also holds the agent's API keys. */}}
{{- define "senaev-com.llmWorkspace.llmSecrets.container" -}}
{{- $rules := dict }}
{{- if .context.Values.git }}
{{- $rules = deepCopy .context.Values.llmSecrets.rules }}
{{- end }}
{{- $apiKeys := dict }}
{{- if .agent }}
{{- range include "senaev-com.llmWorkspace.llmSecrets.apiKeys" .agent | fromJsonArray }}
{{- $_ := set $rules (urlParse .url).host (dict "authorization" (printf "Bearer ${%s}" .vaultKey)) }}
{{- $_ := set $apiKeys .vaultKey true }}
{{- end }}
{{- end }}
- name: llm-secrets
  image: ghcr.io/senaev/llm-secrets:latest
  imagePullPolicy: Always
  restartPolicy: Always
  env:
    - name: MITM_PORT
      value: {{ .context.Values.llmSecrets.port | quote }}
    - name: MITM_RULES
      value: {{ $rules | toJson | quote }}
{{- range $key, $_ := $apiKeys }}
    - name: {{ $key }}
      valueFrom:
        secretKeyRef:
          name: {{ $.secretName }}
          key: {{ $key }}
{{- end }}
{{- if .context.Values.git }}
    - name: GITHUB_APP_CLIENT_ID
      value: {{ .context.Values.git.githubApp.clientId | quote }}
    - name: GITHUB_APP_INSTALLATION_ID
      value: {{ .context.Values.git.githubApp.installationId | quote }}
    - name: GITHUB_APP_PRIVATE_KEY
      valueFrom:
        secretKeyRef:
          name: {{ .secretName }}
          key: {{ .context.Values.git.githubApp.privateKeyVaultKey }}
    - name: CODEX_REVIEW_REPOSITORIES
      value: {{ .context.Values.llmSecrets.codexReviewRepositories | join "," | quote }}
    - name: GITHUB_ADMIN_COMMENT_TOKEN
      valueFrom:
        secretKeyRef:
          name: {{ .secretName }}
          key: {{ .context.Values.git.githubAdminCommentTokenVaultKey }}
{{- end }}
  startupProbe:
    exec:
      command:
        - node
        - -e
        - >-
          require('net').connect({{ .context.Values.llmSecrets.port }}, '127.0.0.1')
          .on('connect', () => process.exit(0)).on('error', () => process.exit(1))
    periodSeconds: 1
    timeoutSeconds: 5
    failureThreshold: 60
  securityContext:
{{ include "senaev-com.llmWorkspace.containerAccess" . | indent 4 }}
  resources:
    requests:
      memory: 32Mi
  volumeMounts:
    - name: llm-secrets
      mountPath: /llm-secrets
{{- end -}}

{{- define "senaev-com.llmWorkspace.llmSecrets.env" -}}
- name: GH_TOKEN
  value: placeholder-llm-secrets-adds-the-real-token
{{- end -}}

{{/* In the agent container: each API key of .agent is a placeholder; the sidecar adds the key. */}}
{{- define "senaev-com.llmWorkspace.llmSecrets.apiKeyPlaceholders" -}}
{{- $names := dict }}
{{- range include "senaev-com.llmWorkspace.llmSecrets.apiKeys" . | fromJsonArray }}
{{- $_ := set $names .vaultKey true }}
{{- end }}
{{- range $name, $_ := $names }}
- name: {{ $name }}
  value: placeholder-llm-secrets-adds-the-real-key
{{- end }}
{{- end -}}

{{- define "senaev-com.llmWorkspace.llmSecrets.volumeMounts" -}}
- name: llm-secrets
  mountPath: /llm-secrets
  readOnly: true
- name: llm-secrets-gh
  mountPath: /usr/local/bin/gh
  subPath: gh
  readOnly: true
- name: llm-secrets-gh
  mountPath: /usr/local/bin/request-codex-review
  subPath: request-codex-review
  readOnly: true
- name: llm-secrets-gh
  mountPath: /etc/gitconfig
  subPath: gitconfig
  readOnly: true
{{- end -}}

{{- define "senaev-com.llmWorkspace.llmSecrets.volumes" -}}
- name: llm-secrets
  emptyDir:
    medium: Memory
    sizeLimit: 2Mi
{{- if .Values.git }}
- name: llm-secrets-gh
  configMap:
    name: {{ printf "%s-llm-secrets" .Values.name }}
    defaultMode: 0555
{{- end }}
{{- end -}}

{{- define "senaev-com.llmWorkspace.llmSecrets.configMap" -}}
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ printf "%s-llm-secrets" .Values.name }}
  namespace: {{ .Release.Namespace }}
data:
  gh: |
    #!/bin/sh
    export HTTPS_PROXY=http://127.0.0.1:{{ .Values.llmSecrets.port }}
    export SSL_CERT_FILE=/llm-secrets/ca-bundle.crt
    unset NO_PROXY no_proxy
    exec /usr/bin/gh "$@"
  request-codex-review: |
    #!/bin/sh
    if [ "$#" -ne 2 ]; then
      echo "Usage: request-codex-review <owner/repository> <pull request number>" >&2
      exit 2
    fi
    exec curl --silent --show-error --fail-with-body --noproxy '*' -X POST \
      "http://127.0.0.1:{{ .Values.llmSecrets.port }}/codex-review/$1/$2"
  gitconfig: |
    [url "https://github.com/"]
      insteadOf = git@github.com:
      insteadOf = ssh://git@github.com/
    [http "https://github.com/"]
      proxy = http://127.0.0.1:{{ .Values.llmSecrets.port }}
      sslCAInfo = /llm-secrets/ca-bundle.crt
{{- end -}}
