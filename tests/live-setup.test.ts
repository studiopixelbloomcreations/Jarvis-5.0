import { describe, expect, it } from 'vitest';
import { buildLiveSetup } from '../src/server/core/voice.js';

/**
 * Regression guard for a real defect: the Live session sent `toolConfig` and `thinkingConfig`
 * inside `setup`, which the endpoint rejects with close code 1007
 * (`Unknown name "toolConfig" at 'setup': Cannot find field.`). The voice orb then sat in
 * RECONNECTING forever and the UI reported the voice as unusable.
 *
 * The provider accepts a fixed set of fields, so this test pins the payload shape rather than
 * trusting that nobody adds a field that "looks right".
 */
describe('Gemini Live setup payload', () => {
  const payload = buildLiveSetup({
    model: 'gemini-3.8-live',
    voiceName: 'Charon',
    systemPrompt: 'You are J.A.R.V.I.S.'
  }) as { setup: Record<string, unknown> };

  it('is sent under a single `setup` key', () => {
    expect(Object.keys(payload)).toEqual(['setup']);
  });

  it('contains only fields BidiGenerateContentSetup declares', () => {
    const allowed = new Set([
      'model',
      'generationConfig',
      'systemInstruction',
      'inputAudioTranscription',
      'outputAudioTranscription',
      'tools'
    ]);
    for (const key of Object.keys(payload.setup)) {
      expect(allowed.has(key), `unexpected setup field "${key}" — the endpoint answers close 1007`).toBe(true);
    }
  });

  it('never sends toolConfig or thinkingConfig, which the endpoint rejects', () => {
    const serialised = JSON.stringify(payload);
    expect(serialised).not.toContain('toolConfig');
    expect(serialised).not.toContain('thinkingConfig');
  });

  it('names the model and voice exactly as configured', () => {
    expect(payload.setup.model).toBe('models/gemini-3.8-live');
    const generationConfig = payload.setup.generationConfig as {
      responseModalities: string[];
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: string } } };
    };
    expect(generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('Charon');
  });

  it('lets function calling work through `tools` alone', () => {
    const tools = payload.setup.tools as Array<{ functionDeclarations: Array<{ name: string }> }>;
    expect(tools[0]?.functionDeclarations.map((d) => d.name)).toEqual(['delegate_to_jarvis']);
  });

  it('accepts a model id that already carries the models/ prefix', () => {
    const again = buildLiveSetup({ model: 'models/gemini-3.8-live', voiceName: 'Charon', systemPrompt: 'x' }) as {
      setup: { model: string };
    };
    expect(again.setup.model).toBe('models/gemini-3.8-live');
  });
});
