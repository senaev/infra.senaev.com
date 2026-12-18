{{/* LLM workspace Telegram login: one bot that logs in Claude Code, its MCP servers and Codex,
and warns before a login expires. It has the bot token, so it runs apart from the agents, which
have no approvals, with a HOME of its own: `claude` and `codex` run here and must not read the
settings, hooks or MCP commands that an agent can write in its HOME. It shares only the credential
folders with the agents; the pods share these host folders through the workspace node selector.
One process reads the updates of the bot. */}}
{{- define "senaev-com.llmWorkspace.telegramLogin" -}}
{{- if or .Values.claudeCode.enabled .Values.codex.enabled }}
{{- $secretName := printf "%s-llm-workspace-telegram-login-env" .Values.name }}
{{- $keys := list .Values.telegramLogin.tokenVaultKey .Values.telegramLogin.userVaultKey }}
{{ include "senaev-com.llmWorkspace.componentSecret" (dict "name" $secretName "namespace" .Release.Namespace "keys" $keys) }}
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ printf "%s-llm-workspace-telegram-login" .Values.name }}
  namespace: {{ .Release.Namespace }}
spec:
  replicas: 1
  # Telegram gives the updates of a bot to one reader at a time.
  strategy:
    type: Recreate
  selector:
    matchLabels:
      app: {{ printf "%s-llm-workspace-telegram-login" .Values.name }}
  template:
    metadata:
      labels:
        app: {{ printf "%s-llm-workspace-telegram-login" .Values.name }}
        vps: {{ .Values.vps }}
        tags.datadoghq.com/service: llm-workspace-telegram-login
        tags.datadoghq.com/env: prod
        tags.datadoghq.com/version: latest
      annotations:
        secret.reloader.stakater.com/reload: {{ $secretName | quote }}
    spec:
{{ include "senaev-com.llmWorkspace.podAccess" . | indent 6 }}
      nodeSelector:
        vps: {{ .Values.vps }}
      containers:
        - name: telegram-login
          image: ghcr.io/senaev/llm-workspace-telegram-login:latest
          imagePullPolicy: Always
          securityContext:
{{ include "senaev-com.llmWorkspace.containerAccess" . | indent 12 }}
          resources:
            requests:
              memory: 128Mi
          env:
            - name: TELEGRAM_BOT_TOKEN
              valueFrom:
                secretKeyRef:
                  name: {{ $secretName }}
                  key: {{ .Values.telegramLogin.tokenVaultKey }}
            - name: TELEGRAM_USER_ID
              valueFrom:
                secretKeyRef:
                  name: {{ $secretName }}
                  key: {{ .Values.telegramLogin.userVaultKey }}
            # /claude_auth and /claude_mcp: the bot writes the MCP servers into its own user config,
            # and the login goes to the folder shared with the claude-code container.
            - name: CLAUDE_CODE_ENABLED
              value: {{ .Values.claudeCode.enabled | quote }}
{{- if .Values.claudeCode.enabled }}
            - name: WORKSPACE_MCP_SERVERS
              value: {{ include "senaev-com.llmWorkspace.claudeMcpServers" . | quote }}
            - name: CLAUDE_SECURESTORAGE_CONFIG_DIR
              value: /claude-credentials
{{- end }}
{{- if .Values.codex.enabled }}
            # /codex_auth and /codex_pair: CODEX_HOME of this container, whose auth.json the bot
            # links to the file shared with the codex container.
            - name: CODEX_HOME
              value: /home/telegram-login/.codex
            - name: CODEX_SHARED_AUTH_PATH
              value: /codex-credentials/auth.json
            - name: CODEX_DAEMON_LOG_FOLDER
              value: /codex-daemon-log
{{- if .Values.codex.remoteControl }}
            # The bot links the control socket of the daemon, which is named by the CODEX_HOME of
            # the codex container (/home/codex/.codex, see _codex.tpl).
            - name: CODEX_AGENT_HOME
              value: /home/codex/.codex
            - name: CODEX_DAEMON_SOCKET_FOLDER
              value: /tmp/codex-daemon-0
{{- end }}
{{- end }}
          volumeMounts:
            - name: home
              mountPath: /home/telegram-login
{{- if .Values.claudeCode.enabled }}
            - name: claude-code-credentials
              mountPath: /claude-credentials
{{- end }}
{{- if .Values.codex.enabled }}
            - name: codex-credentials
              mountPath: /codex-credentials
            # The log of the Codex daemon, for the reason of a failed /codex_pair.
            - name: codex-daemon-log
              mountPath: /codex-daemon-log
              readOnly: true
{{- if .Values.codex.remoteControl }}
            # The control socket of the Codex daemon, for /codex_pair (see _codex.tpl).
            - name: codex-daemon-socket
              mountPath: /tmp/codex-daemon-0
{{- end }}
{{- end }}
      volumes:
        # The HOME of this container: its user configs and the MCP notices. No agent mounts it.
        - name: home
          hostPath:
            path: {{ include "senaev-com.llmWorkspace.hostPath" (dict "context" . "folder" "llm-workspace-telegram-login") }}
            type: DirectoryOrCreate
{{- if .Values.claudeCode.enabled }}
        # .credentials.json of Claude Code (_claude-code.tpl): the login and the MCP tokens.
        - name: claude-code-credentials
          hostPath:
            path: {{ include "senaev-com.llmWorkspace.hostPath" (dict "context" . "folder" "claude-code-credentials") }}
            type: DirectoryOrCreate
{{- end }}
{{- if .Values.codex.enabled }}
        # auth.json of Codex (_codex.tpl).
        - name: codex-credentials
          hostPath:
            path: {{ include "senaev-com.llmWorkspace.hostPath" (dict "context" . "folder" "codex-credentials") }}
            type: DirectoryOrCreate
        # A folder in the HOME of the codex container, which the agent can write: read-only, and the
        # bot does not follow a link there.
        - name: codex-daemon-log
          hostPath:
            path: {{ printf "%s/.codex/app-server-daemon" (include "senaev-com.llmWorkspace.hostPath" (dict "context" . "folder" "codex")) }}
            type: DirectoryOrCreate
{{- if .Values.codex.remoteControl }}
        - name: codex-daemon-socket
          hostPath:
            path: {{ include "senaev-com.llmWorkspace.hostPath" (dict "context" . "folder" "codex-daemon-socket") }}
            type: DirectoryOrCreate
{{- end }}
{{- end }}
---
# Long polling of Telegram and the logins make outbound connections only: no ingress.
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: {{ printf "%s-llm-workspace-telegram-login" .Values.name }}
  namespace: {{ .Release.Namespace }}
spec:
  podSelector:
    matchLabels:
      app: {{ printf "%s-llm-workspace-telegram-login" .Values.name }}
  policyTypes: [Ingress, Egress]
{{ include "senaev-com.llmWorkspace.egress" . }}
{{- end }}
{{- end -}}
