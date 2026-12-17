// Webpack bundles some server assets (the scrcpy server .jar and its LICENSE) as file paths. Under
// ts-node, map such imports to their path so server modules load in tests. Import this before them.
import * as path from 'path';

const extensions = require.extensions as NodeJS.RequireExtensions;
const asPath = (m: NodeModule, filename: string): void => {
    m.exports = filename;
};
extensions['.jar'] = asPath;
const loadJs = extensions['.js'];
// Files without an extension (LICENSE) are otherwise compiled as JavaScript.
extensions['.js'] = (m: NodeModule, filename: string) => (path.extname(filename) === '' ? asPath(m, filename) : loadJs(m, filename));
