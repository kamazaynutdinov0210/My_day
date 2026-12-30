import type { Locale } from "./i18n/messages";

/**
 * Plain-language Privacy Policy and Terms shown inside the app.
 *
 * These describe what the software actually does (local SQLite storage, no
 * telemetry, optional user-configured AI). They are not a substitute for
 * legal advice, and the hosted/server deployment is operated by whoever runs
 * that server — see "operator" notes in the text.
 */
export type LegalSection = {
  title: string;
  paragraphs: string[];
  bullets?: string[];
};

export type LegalDocument = {
  title: string;
  updatedLabel: string;
  intro: string;
  sections: LegalSection[];
  back: string;
};

export type LegalKind = "privacy" | "terms";

export const LEGAL: Record<LegalKind, Record<Locale, LegalDocument>> = {
  privacy: {
    ru: {
      title: "Политика конфиденциальности",
      updatedLabel: "Обновлено 27 декабря 2026 г.",
      intro:
        "My Day — локальное приложение. По умолчанию оно не собирает, не получает и не хранит ваши данные на чужих серверах. Эта страница объясняет, какие данные остаются на вашем компьютере и что происходит при необязательном использовании ИИ.",
      sections: [
        {
          title: "Какие данные хранятся и где",
          paragraphs: [
            "Задачи, проекты, календарь, заметки, напоминания, привычки, записи времени, настройки, история общения с ИИ и служебные журналы хранятся в папке данных на этом компьютере:",
          ],
          bullets: [
            "по умолчанию %LOCALAPPDATA%\\MyDay\\Data (путь можно сменить в Настройках → Данные и копии);",
            "база данных — локальный файл SQLite; отдельного облачного хранилища нет;",
            "для каждого входа — его дата и короткое название браузера и системы, например «Chrome, Windows», чтобы вы узнавали свои устройства в Настройках → Безопасность. Версии, модель телефона и сетевой адрес не сохраняются. Эти записи удаляются вместе с аккаунтом;",
            "резервные копии и экспорт — обычные файлы, которые создаёте вы и храните там, где сами выберете.",
          ],
        },
        {
          title: "Что мы не делаем",
          paragraphs: [
            "В приложении нет телеметрии, рекламы, аналитики поведения, скрытой синхронизации и обязательных внешних аккаунтов. Локальные службы приложения общаются между собой только через петлевой адрес 127.0.0.1 на этом компьютере.",
          ],
        },
        {
          title: "Необязательный ИИ",
          paragraphs: [
            "AI-функции выключены, пока вы сами не укажете провайдера и ключ в Настройках → Провайдер помощника. В этом случае провайдеру отправляется только тот текст, который вы отправили в чат или попросили обработать; задачи, заметки и календарь целиком не передаются.",
            "API-ключ шифруется средствами Windows и не включается в резервные копии, экспорт, журналы или установщик. У выбранного вами провайдера действуют его собственные условия и политика конфиденциальности.",
          ],
        },
        {
          title: "Резервные копии и экспорт",
          paragraphs: [
            "Копии и экспорт создаются по вашей команде и остаются вашими файлами. Пароли, ключи и другие секреты в них не включаются. Ответственность за хранение этих файлов и за доступ к ним несёте вы.",
          ],
        },
        {
          title: "Удаление данных",
          paragraphs: [
            "Аккаунт и связанные данные можно удалить в Настройках. Полностью стереть информацию можно, удалив всю папку данных, например %LOCALAPPDATA%\\MyDay. Удаление приложения через Windows сохраняет папку данных, пока вы не удалите её вручную.",
          ],
        },
        {
          title: "Изменения и серверная версия",
          paragraphs: [
            "Актуальная редакция всегда доступна на этой странице вместе с датой обновления. Если вы используете серверную (не локальную) версию, оператором данных является владелец этого сервера, а не разработчик приложения.",
          ],
        },
        {
          title: "Поддержка",
          paragraphs: [
            "Вопросы и сообщения об ошибках: github.com/kamazaynutdinov0210/My_day/issues (нужен аккаунт GitHub).",
            "Обращения там публичны. Не публикуйте личные данные, пароли, ключи и файлы резервных копий.",
          ],
        },
      ],
      back: "Вернуться в приложение",
    },
    en: {
      title: "Privacy Policy",
      updatedLabel: "Updated December 27, 2026",
      intro:
        "My Day is a local application. By default it does not collect, receive or store your data on anyone else's servers. This page explains what stays on your computer and what happens when you optionally use AI.",
      sections: [
        {
          title: "What data is stored, and where",
          paragraphs: [
            "Tasks, projects, calendar, notes, reminders, habits, time entries, settings, AI conversation history and local logs are stored in a data folder on this computer:",
          ],
          bullets: [
            "by default %LOCALAPPDATA%\\MyDay\\Data (changeable in Settings → Data and backup);",
            "the database is a local SQLite file; there is no cloud storage;",
            "for each sign-in, its date and a short name of the browser and system, such as “Chrome, Windows”, so that you can tell your devices apart in Settings → Security. Versions, the phone model and the network address are not saved. These records are deleted with your account;",
            "backups and exports are ordinary files that you create and keep wherever you choose.",
          ],
        },
        {
          title: "What we do not do",
          paragraphs: [
            "There is no telemetry, advertising, behavioural analytics, hidden sync or required external account. The app's local services talk to each other only over 127.0.0.1 on this machine.",
          ],
        },
        {
          title: "Optional AI",
          paragraphs: [
            "AI features stay off until you configure a provider and key in Settings → Assistant provider. Only the text you send to chat or explicitly ask to process is sent; tasks, notes and calendar data are not transferred in bulk.",
            "The API key is encrypted with Windows protection and is excluded from backups, exports, logs and the installer. Your chosen provider's own terms and privacy policy apply to what it receives.",
          ],
        },
        {
          title: "Backups and exports",
          paragraphs: [
            "Backups and exports are created on your command and remain your files. Passwords, keys and other secrets are not included. You are responsible for storing these files and for who can access them.",
          ],
        },
        {
          title: "Deleting data",
          paragraphs: [
            "You can delete your account and its data in Settings. To erase everything, delete the whole data folder, e.g. %LOCALAPPDATA%\\MyDay. Uninstalling My Day through Windows keeps the data folder until you delete it yourself.",
          ],
        },
        {
          title: "Changes and server deployments",
          paragraphs: [
            "The current version is always available on this page together with its update date. If you use a hosted (non-local) deployment, the operator of that server — not the app's author — is the data controller.",
          ],
        },
        {
          title: "Support",
          paragraphs: [
            "Questions and bug reports: github.com/kamazaynutdinov0210/My_day/issues (requires a GitHub account).",
            "Issues there are public. Do not post personal data, passwords, keys or backup files.",
          ],
        },
      ],
      back: "Back to the app",
    },
    uz: {
      title: "Maxfiylik siyosati",
      updatedLabel: "2026-yil 27-dekabrda yangilandi",
      intro:
        "My Day — bu lokal dastur. Standart holatda u sizning ma'lumotlaringizni boshqa serverlarda to'plamaydi, olmaydi va saqlamaydi. Bu sahifa qanday ma'lumotlar kompyuteringizda qolishini va ixtiyoriy AI ishlatilganda nima sodir bo'lishini tushuntiradi.",
      sections: [
        {
          title: "Qanday ma'lumotlar va qayerda saqlanadi",
          paragraphs: [
            "Vazifalar, loyihalar, kalendar, eslatmalar, odatlar, vaqt yozuvlari, sozlamalar, AI suhbat tarixi va lokal jurnallar shu kompyuterdagi ma'lumotlar papkasida saqlanadi:",
          ],
          bullets: [
            "standart bo'yicha %LOCALAPPDATA%\\MyDay\\Data (Sozlamalar → Ma'lumotlar va nusxalar orqali o'zgartiriladi);",
            "ma'lumotlar bazasi — lokal SQLite fayli; bulutli saqlash yo'q;",
            "har bir kirish uchun — uning sanasi hamda brauzer va tizimning qisqa nomi, masalan “Chrome, Windows”: Sozlamalar → Xavfsizlik bo'limida qurilmalaringizni shu orqali taniysiz. Versiyalar, telefon modeli va tarmoq manzili saqlanmaydi. Bu yozuvlar akkaunt bilan birga o'chiriladi;",
            "zaxira nusxalar va eksport — siz yaratadigan va o'zingiz tanlagan joyda saqlaydigan oddiy fayllar.",
          ],
        },
        {
          title: "Biz nima qilmaymiz",
          paragraphs: [
            "Dasturda telemetriya, reklama, xatti-harakatlar tahlili, yashirin sinxronizatsiya va majburiy tashqi akkaunt yo'q. Lokal xizmatlar faqat shu kompyuterdagi 127.0.0.1 manzili orqali muloqot qiladi.",
          ],
        },
        {
          title: "Ixtiyoriy AI",
          paragraphs: [
            "AI funksiyalari siz Sozlamalar → Yordamchi provayderida provayder va kalitni ko'rsatmaguningizcha o'chirilgan. Faqat siz chatga yuborgan yoki qayta ishlashni so'ragan matn yuboriladi; vazifalar, eslatmalar va kalendar to'liq uzatilmaydi.",
            "API kaliti Windows himoyasi bilan shifrlanadi va zaxira nusxalar, eksport, jurnallar hamda o'rnatuvchiga kiritilmaydi. Tanlagan provayderingizning o'z shartlari va maxfiylik siyosati amal qiladi.",
          ],
        },
        {
          title: "Zaxira nusxalar va eksport",
          paragraphs: [
            "Zaxira nusxalar va eksport sizning buyrug'ingiz bilan yaratiladi va sizning fayllaringiz bo'lib qoladi. Parollar, kalitlar va boshqa sirlar ularga kiritilmaydi. Bu fayllarni saqlash va ularga kirish huquqi uchun siz javobgarsiz.",
          ],
        },
        {
          title: "Ma'lumotlarni o'chirish",
          paragraphs: [
            "Akkaunt va unga tegishli ma'lumotlarni Sozlamalarda o'chirish mumkin. Hamma narsani butunlay o'chirish uchun ma'lumotlar papkasini, masalan %LOCALAPPDATA%\\MyDay ni o'chiring. Windows orqali dasturni o'chirish ma'lumotlar papkasini siz o'zingiz o'chirmaguningizcha saqlab qoladi.",
          ],
        },
        {
          title: "O'zgarishlar va server versiyasi",
          paragraphs: [
            "Joriy tahrir har doim shu sahifada yangilanish sanasi bilan birga mavjud. Agar server (lokal bo'lmagan) versiyadan foydalansangiz, ma'lumotlar operatori — dastur muallifi emas, o'sha server egasi.",
          ],
        },
        {
          title: "Yordam",
          paragraphs: [
            "Savollar va xatolar haqida xabarlar: github.com/kamazaynutdinov0210/My_day/issues (GitHub akkaunti kerak).",
            "U yerdagi murojaatlar hammaga ochiq. Shaxsiy ma'lumotlar, parollar, kalitlar va zaxira nusxa fayllarini joylamang.",
          ],
        },
      ],
      back: "Ilovaga qaytish",
    },
  },
  terms: {
    ru: {
      title: "Условия использования",
      updatedLabel: "Обновлено 23 декабря 2026 г.",
      intro:
        "Это краткие и понятные условия использования My Day. Пользуясь приложением, вы соглашаетесь с ними. Если вы не согласны — не используйте приложение.",
      sections: [
        {
          title: "Использование приложения",
          paragraphs: [
            "My Day предоставляется для личной и служебной продуктивности. Вы обязуетесь использовать его законно и не пытаться нарушить работу приложения, обойти его защиту или использовать чужие данные без разрешения.",
          ],
        },
        {
          title: "Ваши данные и резервные копии",
          paragraphs: [
            "Все данные хранятся локально и принадлежат вам. Регулярно создавайте резервные копии: приложение помогает с этим, но не может гарантировать восстановление после потери диска, удаления папки данных, вредоносного ПО или ошибки пользователя.",
          ],
        },
        {
          title: "Необязательный ИИ",
          paragraphs: [
            "Ответы ИИ могут быть неточными или неполными и не являются профессиональной консультацией. Предложенные действия применяются только после вашего явного подтверждения, и вы отвечаете за их проверку перед использованием.",
            "Сторонние AI-провайдеры работают по своим условиям; ключи, оплата и соблюдение их правил — ваша ответственность.",
          ],
        },
        {
          title: "Гарантии и ответственность",
          paragraphs: [
            "Приложение предоставляется «как есть», без гарантий пригодности для конкретных целей. В максимально допустимой законом степени автор не несёт ответственности за косвенные убытки или потерю данных. Ничто в этих условиях не ограничивает ваши неотъемлемые права потребителя, предусмотренные применимым законом.",
          ],
        },
        {
          title: "Обновления и изменения условий",
          paragraphs: [
            "Обновления устанавливаются вами вручную; перед миграцией базы приложение создаёт резервную копию. Актуальная редакция условий всегда доступна на этой странице вместе с датой обновления.",
          ],
        },
        {
          title: "Лицензия",
          paragraphs: [
            "Приложение бесплатно для личного и служебного использования. Все права на My Day сохраняются за автором: копировать, изменять, распространять или продавать приложение либо его исходный код без письменного разрешения нельзя.",
            "Сторонние компоненты распространяются по собственным лицензиям.",
          ],
        },
        {
          title: "Поддержка",
          paragraphs: [
            "Вопросы и сообщения об ошибках: github.com/kamazaynutdinov0210/My_day/issues (нужен аккаунт GitHub).",
            "Обращения там публичны. Не публикуйте личные данные, пароли, ключи и файлы резервных копий.",
          ],
        },
      ],
      back: "Вернуться в приложение",
    },
    en: {
      title: "Terms of Use",
      updatedLabel: "Updated December 23, 2026",
      intro:
        "These are short, plain-language terms for using My Day. By using the app you agree to them. If you do not agree, please do not use the app.",
      sections: [
        {
          title: "Using the app",
          paragraphs: [
            "My Day is provided for personal and business productivity. You agree to use it lawfully and not to disrupt it, bypass its security, or use other people's data without permission.",
          ],
        },
        {
          title: "Your data and backups",
          paragraphs: [
            "All data is stored locally and belongs to you. Make backups regularly: the app helps you do so, but it cannot guarantee recovery after disk failure, deletion of the data folder, malware or user error.",
          ],
        },
        {
          title: "Optional AI",
          paragraphs: [
            "AI answers may be inaccurate or incomplete and are not professional advice. Proposed actions are applied only after your explicit confirmation, and you are responsible for reviewing them before use.",
            "Third-party AI providers operate under their own terms; keys, payment and compliance with their rules are your responsibility.",
          ],
        },
        {
          title: "Warranty and liability",
          paragraphs: [
            "The app is provided \"as is\", without warranties of fitness for a particular purpose. To the maximum extent permitted by law, the author is not liable for indirect damages or data loss. Nothing in these terms limits your mandatory consumer rights under applicable law.",
          ],
        },
        {
          title: "Updates and changes",
          paragraphs: [
            "Updates are installed manually by you; the app takes a backup before database migrations. The current version of these terms is always available on this page with its update date.",
          ],
        },
        {
          title: "Licence",
          paragraphs: [
            "The app is free to use for personal and business purposes. All rights in My Day are reserved by its author: you may not copy, modify, redistribute or sell the app or its source code without written permission.",
            "Third-party components are covered by their own licences.",
          ],
        },
        {
          title: "Support",
          paragraphs: [
            "Questions and bug reports: github.com/kamazaynutdinov0210/My_day/issues (requires a GitHub account).",
            "Issues there are public. Do not post personal data, passwords, keys or backup files.",
          ],
        },
      ],
      back: "Back to the app",
    },
    uz: {
      title: "Foydalanish shartlari",
      updatedLabel: "2026-yil 23-dekabrda yangilandi",
      intro:
        "Bu My Day dan foydalanish uchun qisqa va tushunarli shartlar. Ilovadan foydalanib, siz ularga rozilik bildirasiz. Agar rozi bo'lmasangiz, ilovadan foydalanmang.",
      sections: [
        {
          title: "Ilovadan foydalanish",
          paragraphs: [
            "My Day shaxsiy va ish unumdorligi uchun taqdim etiladi. Siz undan qonuniy foydalanishga, uning ishini buzmaslikka, himoyasini chetlab o'tmaslikka va boshqalarning ma'lumotlarini ruxsatsiz ishlatmaslikka majburiyatsiz.",
          ],
        },
        {
          title: "Ma'lumotlaringiz va zaxira nusxalar",
          paragraphs: [
            "Barcha ma'lumotlar lokal saqlanadi va sizga tegishli. Muntazam zaxira nusxa yarating: ilova bunga yordam beradi, lekin disk yo'qolishi, ma'lumotlar papkasi o'chirilishi, zararli dastur yoki foydalanuvchi xatosidan keyin tiklanishni kafolatlay olmaydi.",
          ],
        },
        {
          title: "Ixtiyoriy AI",
          paragraphs: [
            "AI javoblari noto'g'ri yoki to'liq bo'lmasligi mumkin va professional maslahat hisoblanmaydi. Taklif qilingan amallar faqat siz aniq tasdiqlaganingizdan keyin qo'llaniladi va ulardan foydalanishdan oldin tekshirish sizning zimmangizda.",
            "Uchinchi tomon AI provayderlari o'z shartlari asosida ishlaydi; kalitlar, to'lov va ularning qoidalariga rioya qilish sizning javobgarligingizdir.",
          ],
        },
        {
          title: "Kafolat va javobgarlik",
          paragraphs: [
            "Ilova \"bor holatida\" taqdim etiladi, muayyan maqsadga yaroqlilik kafolatisiz. Qonun ruxsat bergan maksimal darajada muallif bilvosita zararlar yoki ma'lumot yo'qolishi uchun javobgar emas. Bu shartlar amaldagi qonun bo'yicha sizning majburiy iste'molchi huquqlaringizni cheklamaydi.",
          ],
        },
        {
          title: "Yangilanishlar va shartlar o'zgarishi",
          paragraphs: [
            "Yangilanishlarni siz qo'lda o'rnatasiz; ma'lumotlar bazasi migratsiyasidan oldin ilova zaxira nusxa oladi. Ushbu shartlarning joriy tahriri har doim shu sahifada yangilanish sanasi bilan mavjud.",
          ],
        },
        {
          title: "Litsenziya",
          paragraphs: [
            "Ilovadan shaxsiy va ish maqsadlarida bepul foydalanish mumkin. My Day ga bo'lgan barcha huquqlar muallifga tegishli: ilovani yoki uning manba kodini yozma ruxsatsiz nusxalash, o'zgartirish, tarqatish yoki sotish mumkin emas.",
            "Uchinchi tomon komponentlari o'z litsenziyalari asosida tarqatiladi.",
          ],
        },
        {
          title: "Yordam",
          paragraphs: [
            "Savollar va xatolar haqida xabarlar: github.com/kamazaynutdinov0210/My_day/issues (GitHub akkaunti kerak).",
            "U yerdagi murojaatlar hammaga ochiq. Shaxsiy ma'lumotlar, parollar, kalitlar va zaxira nusxa fayllarini joylamang.",
          ],
        },
      ],
      back: "Ilovaga qaytish",
    },
  },
};
