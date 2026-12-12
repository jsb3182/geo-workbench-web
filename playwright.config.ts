import {defineConfig} from '@playwright/test'
export default defineConfig({use:{baseURL:process.env.TEST_URL||'http://127.0.0.1:5179',channel:'chrome',launchOptions:{args:['--enable-unsafe-swiftshader']}},workers:1,outputDir:'build/results'})
