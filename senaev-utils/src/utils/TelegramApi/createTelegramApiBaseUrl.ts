export const createTelegramApiBaseUrl = (token: string) => {
    return `https://api.telegram.org/bot${token}`;
};

export const createTelegramApiBaseFileUrl = (token: string) => {
    return `https://api.telegram.org/file/bot${token}`;
};
