{{- define "senaev-com.llmWorkspace.llmSecrets.container" -}}
- name: llm-secrets
  image: ghcr.io/senaev/llm-secrets:latest
  imagePullPolicy: Always
  restartPolicy: Always
  env:
    - name: MITM_PORT
      value: {{ .context.Values.llmSecrets.port | quote }}
    - name: MITM_RULES
      value: {{ .context.Values.llmSecrets.rules | toJson | quote }}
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
- name: llm-secrets-gh
  configMap:
    name: {{ printf "%s-llm-secrets" .Values.name }}
    defaultMode: 0555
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
