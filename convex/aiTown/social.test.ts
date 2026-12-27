import { NEEDS, drain } from './needs';
import { Social, creditMessage, setSocialTo, socialState } from './social';

const MINUTE = 60_000;
const chat = (social: Social, messages: number) => {
  for (let i = 0; i < messages; i++) creditMessage(social);
};
const awake = (social: Social, minutes: number) => {
  for (let i = 0; i < minutes; i++) drain(social, NEEDS.social, MINUTE);
  return socialState(social);
};

describe('company (town-eno.10.6)', () => {
  test('a short chat keeps the loneliest character from being very lonely for a good while', () => {
    const social = setSocialTo(0);
    chat(social, 6);
    expect(socialState(social)).toBe('lonely');
    expect(awake(social, 20)).toBe('lonely');
    expect(awake(social, 2)).toBe('very lonely');
  });

  test('one good chat a town day is enough; going without is still felt within the day', () => {
    const social = setSocialTo(100);
    expect(awake(social, 60)).toBe('lonely');
    chat(social, 9);
    expect(awake(social, 44)).toBe('fine');
  });
});
