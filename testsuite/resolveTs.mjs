import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function resolve(specifier, context, next) {
    const relative = specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('file:');
    if (relative && specifier.endsWith('.js') && context.parentURL) {
        const url = new URL(specifier, context.parentURL);
        const path = fileURLToPath(url);
        if (!existsSync(path) && existsSync(path.slice(0, -3) + '.ts')) return next(url.href.slice(0, -3) + '.ts', context);
    }
    return next(specifier, context);
}
