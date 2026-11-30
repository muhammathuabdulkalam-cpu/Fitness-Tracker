import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { parseCultSmartScalePdf } from './cultPdfParser.ts';
import { createApiApp } from './api.ts';

const SAMPLE_PDF_LATEST = '/Users/muhammathuabdulkalam/Downloads/1795929076061.pdf';
const SAMPLE_PDF_PREV = path.resolve(process.cwd(), 'public/assets/aistudio/1795691794543_570acd7e.pdf');

test('parseCultSmartScalePdf extracts all metrics and units from provided Cult.fit PDF', () => {
  const buf = fs.readFileSync(SAMPLE_PDF_LATEST);
  const parsed = parseCultSmartScalePdf(buf);
  assert.ok(parsed, 'Expected Cult PDF to parse deterministically');

  assert.equal(parsed.reportName, 'Afzal');
  assert.equal(parsed.reportDate, '2026-11-29');
  assert.equal(parsed.reportTimestamp, '2026-11-29 10:30:07');
  assert.equal(parsed.gender, 'male');
  assert.equal(parsed.age, 24);
  assert.equal(parsed.heightCm, 178);
  assert.equal(parsed.healthScore, 84);
  assert.equal(parsed.weightKg, 91);
  assert.equal(parsed.bodyWaterKg, 45.7);
  assert.equal(parsed.proteinKg, 11.6);
  assert.equal(parsed.fatMassKg, 23.2);
  assert.equal(parsed.othersKg, 10.6);
  assert.equal(parsed.idealWeightKg, 69.7);
  assert.equal(parsed.weightControlKg, -21.3);
  assert.equal(parsed.fatControlKg, -12.1);
  assert.equal(parsed.muscleControlKg, 0);
  assert.equal(parsed.bmrKcal, 1890);
  assert.equal(parsed.bodyFatPercent, 25.5);
  assert.equal(parsed.visceralFat, 11);
  assert.equal(parsed.boneMassKg, 3.2);
  assert.equal(parsed.boneMassStatus, 'Standard');
  assert.equal(parsed.muscleMassKg, 61);
  assert.equal(parsed.muscleMassStatus, 'Excellent');
  assert.equal(parsed.skeletalMuscleKg, 35.2);
  assert.equal(parsed.skeletalMuscleStatus, 'Excellent');
  assert.equal(parsed.bmi, 28.7);
  assert.equal(parsed.bodyType, 'Muscular overweight');
  assert.equal(parsed.metabolicAge, 30);
  assert.equal(parsed.subcutaneousFatKg, 15.5);
  assert.equal(parsed.healthEvaluation, 'Good');
  assert.equal(parsed.leanBodyMassKg, 67.8);
  assert.equal(parsed.validationWarnings.length, 0);
  assert.ok(parsed.reportFingerprint);
});

test('parseCultSmartScalePdf extracts distinct values from earlier Cult.fit PDF', () => {
  const buf = fs.readFileSync(SAMPLE_PDF_PREV);
  const parsed = parseCultSmartScalePdf(buf);
  assert.ok(parsed);
  assert.equal(parsed.reportDate, '2026-11-20');
  assert.equal(parsed.weightKg, 91.25);
  assert.equal(parsed.bodyFatPercent, 25.6);
  assert.equal(parsed.muscleMassKg, 61.1);
  assert.equal(parsed.bmrKcal, 1893);
  assert.equal(parsed.leanBodyMassKg, 67.9);
  assert.equal(parsed.bodyType, 'Muscular overweight');
});

test('POST /api/ai/analyze-cult-report processes sample PDF end-to-end and returns authoritative roadmap', async () => {
  const app = createApiApp();
  const base64 = fs.readFileSync(SAMPLE_PDF_LATEST).toString('base64');
  const payload = JSON.stringify({
    fileDataBase64: base64,
    mimeType: 'application/pdf',
    fileName: '1795929076061.pdf',
    profile: {
      name: 'Afzal',
      age: 24,
      gender: 'male',
      heightCm: 178,
      currentWeightKg: 91,
      goalWeightKg: 75,
      activityLevel: 'moderately_active',
      dailyStepGoal: 10000,
      weeklyPaceKg: -0.5,
    },
  });

  const req = new IncomingMessage(new Socket());
  req.method = 'POST';
  req.url = '/api/ai/analyze-cult-report';
  req.headers = {
    'content-type': 'application/json',
    'content-length': String(Buffer.byteLength(payload)),
  };

  let statusCode = 200;
  const chunks: Buffer[] = [];
  const res = await new Promise<{ status: number; body: string }>((resolve) => {
    const mockRes = new ServerResponse(req);
    mockRes.statusCode = 200;
    mockRes.write = ((chunk: Buffer | string) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return true;
    }) as typeof mockRes.write;
    mockRes.end = ((chunk?: Buffer | string) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      resolve({ status: mockRes.statusCode ?? statusCode, body: Buffer.concat(chunks).toString('utf8') });
      return mockRes;
    }) as typeof mockRes.end;

    app(req, mockRes);
    req.push(payload);
    req.push(null);
  });

  assert.equal(res.status, 200);
  const json = JSON.parse(res.body) as {
    extractedMetrics: Record<string, unknown>;
    goalRoadmap: { recommendedDailyCalories: number; recommendedProteinG: number };
    reportFingerprint: string;
    _meta: { provider: string };
  };

  assert.equal(json._meta.provider, 'cult-pdf-parser');
  assert.equal(json.extractedMetrics.weightKg, 91);
  assert.equal(json.extractedMetrics.reportDate, '2026-11-29');
  assert.equal(json.extractedMetrics.bodyType, 'Muscular overweight');
  assert.ok(json.reportFingerprint);
  // Katch-McArdle (67.8 LBM) -> 1834 BMR * 1.55 = 2843 TDEE - 550 = 2293 kcal; Protein 67.8*2.2 = 149g
  assert.equal(json.goalRoadmap.recommendedDailyCalories, 2293);
  assert.equal(json.goalRoadmap.recommendedProteinG, 149);
});
