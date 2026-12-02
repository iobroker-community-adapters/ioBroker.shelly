// ioBroker eslint template configuration file for js and ts files
// Please note that esm or react based modules need additional modules loaded.
import config from '@iobroker/eslint-config';

export default [
    ...config,
    {
        // specify files to exclude from linting here
        ignores: [
            '.claude/',
            '.dev-server/',
            '.vscode/',
            '**/*.test.js',
            'test/**/*.js',
            '*.config.mjs',
            'tasks.mts',
            'build',
            'admin/build',
            'admin/custom/',
            'src-admin/',
            'admin/words.js',
            'admin/admin.d.ts',
            '**/adapter-config.d.ts',
            '**/external-modules.d.ts',
        ],
    },
    {
        rules: {
            'jsdoc/require-jsdoc': 'off',
            'jsdoc/require-param-description': 'off',
            'jsdoc/require-returns-description': 'off',
            'jsdoc/require-returns-check': 'off',
        },
    },
    {
        // Copied unchanged from ioBroker.ble-gateway (src/lib/ble-gateway-client.ts), which does not require @param tags
        files: ['src/lib/ble-gateway-client.ts'],
        rules: {
            'jsdoc/require-param': 'off',
        },
    },
];