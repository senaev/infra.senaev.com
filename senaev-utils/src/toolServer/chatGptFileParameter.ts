/**
 * A file that the user attached in ChatGPT, as ChatGPT passes it to a tool parameter listed in
 * `_meta['openai/fileParams']`. Read it with `readChatGptFile`.
 */
export const CHATGPT_FILE_PARAMETER_SCHEMA = {
    type: 'object',
    properties: {
        download_url: { type: 'string' },
        file_id: { type: 'string' },
        mime_type: { type: 'string' },
        file_name: { type: 'string' },
    },
    required: [
        'download_url',
        'file_id',
    ],
    additionalProperties: false,
};
