/** A rendering failure is distinct from an absent or invalid anatomy asset. */
export class AnatomyRendererUnavailableError extends Error {
  constructor(cause: unknown) {
    super('Anatomy WebGL renderer unavailable', {cause});
    this.name = 'AnatomyRendererUnavailableError';
  }
}
export function anatomyLoadFailure(error: unknown): 'renderer' | 'model' {
  return error instanceof AnatomyRendererUnavailableError ? 'renderer' : 'model';
}
export function anatomyLoadFailureMessage(failure: 'renderer' | 'model', language: 'he' | 'en'): string {
  if (failure === 'renderer') return language === 'he'
    ? 'לא ניתן להפעיל את מנוע התלת־ממד בדפדפן זה. אפשר להמשיך ללמוד דרך רשימת המבנים וכרטיסי הלמידה, או לנסות בדפדפן שתומך ב־WebGL 2.'
    : 'The 3D renderer could not start in this browser. You can still use the structure list and learning cards, or try a browser that supports WebGL 2.';
  return language === 'he'
    ? 'לא ניתן לטעון את המודל. רשימת האזורים והמידע עדיין זמינה.'
    : 'Unable to load the model. The region list and learning information remain available.';
}
