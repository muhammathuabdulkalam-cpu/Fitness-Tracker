import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { createApiApp } from './api.js';

const geminiApiKey = defineSecret('GEMINI_API_KEY');

export const api = onRequest(
  {
    region: 'asia-south1',
    secrets: [geminiApiKey],
    timeoutSeconds: 120,
    maxInstances: 5,
  },
  createApiApp()
);
