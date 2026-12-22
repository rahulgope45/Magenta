import { resolve } from 'node:path'
import { API_PORT } from '../core/config.ts'
import { createApp } from './app.ts'
import { Store } from './store.ts'

const file = resolve(process.env.MAGENTA_FILE ?? 'designs/untitled.json')
createApp(new Store(file)).listen(API_PORT, '127.0.0.1', () => console.log(`Magenta is editing ${file}`))
