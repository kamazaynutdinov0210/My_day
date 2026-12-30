/** The mails of the app in its three languages. (Reminders by mail are written by workers/reminders.) */
const TEXTS = {
  en: {
    verify: {
      subject: 'Verify your My Day email',
      before: 'Open this link to verify your email:',
      link: 'Verify email',
      after: 'The link expires in 24 hours and can be used only once.',
    },
    reset: {
      subject: 'Reset your My Day password',
      before: 'You requested a password reset. Open this link to set a new password:',
      link: 'Set a new password',
      after: 'The link expires in 1 hour and can be used only once.',
    },
  },
  ru: {
    verify: {
      subject: 'Подтвердите почту для My Day',
      before: 'Чтобы подтвердить почту, откройте ссылку:',
      link: 'Подтвердить почту',
      after: 'Ссылка одноразовая и действует 24 часа.',
    },
    reset: {
      subject: 'Сброс пароля My Day',
      before: 'Вы запросили сброс пароля. Чтобы задать новый пароль, откройте ссылку:',
      link: 'Задать новый пароль',
      after: 'Ссылка одноразовая и действует 1 час.',
    },
  },
  uz: {
    verify: {
      subject: 'My Day uchun pochtangizni tasdiqlang',
      before: 'Pochtangizni tasdiqlash uchun havolani oching:',
      link: 'Pochtani tasdiqlash',
      after: 'Havola bir martalik va 24 soat amal qiladi.',
    },
    reset: {
      subject: 'My Day parolini tiklash',
      before: "Siz parolni tiklashni so'radingiz. Yangi parol o'rnatish uchun havolani oching:",
      link: "Yangi parol o'rnatish",
      after: 'Havola bir martalik va 1 soat amal qiladi.',
    },
  },
};

/**
 * A mail with one link. `acceptLanguage` is the header of the request that asked for it: the web app puts the language
 * of the page there, so nothing about it has to be stored. The first known language counts, otherwise it is English.
 */
export function mailText(kind: 'verify' | 'reset', url: string, acceptLanguage = '') {
  const language = (/\b(en|ru|uz)\b/.exec(acceptLanguage.toLowerCase())?.[1] ?? 'en') as keyof typeof TEXTS;
  const { subject, before, link, after } = TEXTS[language][kind];
  return {
    subject,
    bodyText: `${before}\n${url}\n\n${after}`,
    bodyHtml: `<p>${before}</p><p><a href="${url}">${link}</a></p><p>${after}</p>`,
  };
}
