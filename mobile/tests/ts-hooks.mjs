// Pozwala testom w Node importować pliki .ts bez rozszerzenia (jak robi to bundler aplikacji).
export async function resolve(specifier, context, next) {
  try { return await next(specifier, context); } catch (e) {
    if (specifier.startsWith('.') && !/\.\w+$/.test(specifier)) return next(specifier + '.ts', context);
    throw e;
  }
}
