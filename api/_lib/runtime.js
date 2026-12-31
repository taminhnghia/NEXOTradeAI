import { createStorage } from './storage.js';
import { createBotEngine } from './botEngine.js';

let singletonStorage = null;
let singletonEngine = null;

export function getRuntime() {
  if (!singletonStorage) {
    singletonStorage = createStorage();
  }
  if (!singletonEngine) {
    singletonEngine = createBotEngine(singletonStorage);
  }
  return { storage: singletonStorage, botEngine: singletonEngine };
}
