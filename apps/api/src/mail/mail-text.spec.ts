import { describe, expect, it } from 'vitest';
import { mailText } from './mail-text';

const LINK = 'https://my-day.example/verify-email#token=abc';

describe('mailText', () => {
  it.each([
    ['en', 'Verify your My Day email'],
    ['ru', 'Подтвердите почту для My Day'],
    ['uz', 'My Day uchun pochtangizni tasdiqlang'],
    // What a browser sends by itself: the languages of the person, the favourite one first.
    ['uz-UZ,uz;q=0.9,ru;q=0.8,en;q=0.7', 'My Day uchun pochtangizni tasdiqlang'],
    ['de-DE,de;q=0.9,ru;q=0.8', 'Подтвердите почту для My Day'],
    ['de', 'Verify your My Day email'],
    ['', 'Verify your My Day email'],
    [undefined, 'Verify your My Day email'],
  ])('takes the first language it knows from "%s"', (languages, subject) => {
    expect(mailText('verify', LINK, languages).subject).toBe(subject);
  });

  it.each(['en', 'ru', 'uz'])('has the link in both forms of every mail (%s)', (language) => {
    for (const kind of ['verify', 'reset'] as const) {
      const { bodyText, bodyHtml } = mailText(kind, LINK, language);
      expect(bodyText.split(LINK)).toHaveLength(2);
      expect(bodyHtml.split(`href="${LINK}"`)).toHaveLength(2);
    }
  });
});
