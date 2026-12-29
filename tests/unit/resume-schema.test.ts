import { expect, it } from 'vitest';
import { z } from 'zod';
import { aiResumeSchema } from '../../src/shared/resume-schema';

it('meets strict mode: closed objects, all required, no unions', () => {
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    const n = node as Record<string, unknown>;
    expect(n.anyOf ?? n.oneOf).toBeUndefined();
    if (n.type === 'object') {
      expect(n.additionalProperties).toBe(false);
      expect([...(n.required as string[])].sort()).toEqual(Object.keys(n.properties as object).sort());
    }
    Object.values(n).forEach(visit);
  };
  visit(z.toJSONSchema(aiResumeSchema));
});
