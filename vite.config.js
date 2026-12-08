import { defineConfig, loadEnv } from 'vite';
import { resolve } from 'path';
import { glob } from 'glob';
import { readFirebaseConfig } from './src/lib/firebase-config.js';

// Find all HTML files in the root to use as entry points
const htmlFiles = glob.sync('*.html').reduce((entries, file) => {
    const name = file.replace(/\.html$/, '');
    entries[name] = resolve(__dirname, file);
    return entries;
}, {});

export default defineConfig(({ command, mode }) => {
    // Stop a build that has no Firebase config, instead of shipping an app
    // that fails at start. (.env.production for npm run build.)
    if (command === 'build') readFirebaseConfig(loadEnv(mode, __dirname, 'VITE_'));
    return {
        root: '.',
        build: {
            outDir: 'dist',
            rollupOptions: {
                input: htmlFiles,
                output: {
                    // Manual chunk splitting for better caching
                    // Only vendor code is split by hand. App code is left to Rollup,
                    // so a page loads only the modules it imports. (A hand-made
                    // 'canvas' chunk pulled shared helpers in, and sign-in loaded it.)
                    manualChunks(id) {
                        // Firestore in its own chunk: sign-in needs only app + auth.
                        if (id.includes('node_modules/@firebase/firestore') || id.includes('node_modules/firebase/firestore')) {
                            return 'vendor-firestore';
                        }
                        // Other Firebase packages (app, auth)
                        if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
                            return 'vendor-firebase';
                        }
                        // Other vendor dependencies
                        if (id.includes('node_modules')) {
                            return 'vendor';
                        }
                    },
                    // Optimize chunk naming for better caching
                    chunkFileNames: 'assets/[name]-[hash].js',
                    entryFileNames: 'assets/[name]-[hash].js',
                    assetFileNames: 'assets/[name]-[hash].[ext]',
                },
            },
            emptyOutDir: true,
            // Increase chunk size warning limit (500kb is reasonable for modern apps)
            chunkSizeWarningLimit: 500,
            // Enable minification and tree-shaking
            minify: 'esbuild',
            target: 'es2020',
            // Optimize CSS
            cssCodeSplit: true,
            cssMinify: true,
            // Source maps for production debugging (optional, can disable for smaller builds)
            sourcemap: false,
        },
        server: {
            port: 5173,
            host: true, // Listen on all network interfaces (0.0.0.0)
            open: true
        },
        // Strip console.log/info/debug from production builds. warn and error stay
        // so failures are still visible until real error monitoring is added.
        esbuild: {
            pure: ['console.log', 'console.info', 'console.debug'],
        },
        // Optimize deps
        optimizeDeps: {
            include: ['firebase/app', 'firebase/firestore', 'firebase/auth'],
            exclude: [],
        },
    };
});
