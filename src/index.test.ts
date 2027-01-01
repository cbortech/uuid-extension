import { describe, expect, test } from 'vitest';
import { CBOR, Tag, type ParseWarning } from '@cbortech/cbor';
import { CborByteString, CborTag, type CborItem } from '@cbortech/cbor/ast';
import { decideTaggedAppSeqRendering } from '@cbortech/cbor/cdn';
import { UUID } from '@cbortech/uuid';
import {
  CborTaggedUuidAsUUIDExt,
  CborTaggedUuidExt,
  CborUuidExt,
  uuid,
  uuid_as_UUID,
} from './index';

const hexToBytes = (hex: string): Uint8Array =>
  new Uint8Array(hex.match(/.{2}/g)!.map((b) => parseInt(b, 16)));

const bytesToHex = (bytes: Uint8Array): string =>
  Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

const TEXT = '019e226f-78d8-7892-8c91-79013e6905e2';
const TEXT_UPPER = '019E226F-78D8-7892-8C91-79013E6905E2';
const BYTES = new Uint8Array([
  0x01, 0x9e, 0x22, 0x6f, 0x78, 0xd8, 0x78, 0x92, 0x8c, 0x91, 0x79, 0x01, 0x3e,
  0x69, 0x05, 0xe2,
]);

const cbor = new CBOR({ extensions: [uuid] });

describe("uuid — uuid'...'", () => {
  test('parses UUID app-string into a bare 16-byte string', () => {
    const value = cbor.fromCDN(`uuid'${TEXT}'`);

    expect(value).toBeInstanceOf(CborUuidExt);
    expect((value as CborUuidExt).value).toEqual(BYTES);
    expect(value.toJS()).toEqual(BYTES);
    expect(value.toCDN()).toBe(`uuid'${TEXT}'`);
  });

  test('parses raw app-string form', () => {
    const value = cbor.fromCDN(`uuid\`${TEXT}\``);

    expect(value).toBeInstanceOf(CborUuidExt);
    expect((value as CborUuidExt).value).toEqual(BYTES);
    expect(value.toCDN()).toBe(`uuid'${TEXT}'`);
  });

  test('normalizes uppercase hex to lowercase canonical CDN', () => {
    const value = cbor.fromCDN(`uuid'${TEXT_UPPER}'`);

    expect(value.toCDN()).toBe(`uuid'${TEXT}'`);
  });

  test('falls back to plain byte string when appPrefix is false', () => {
    const value = cbor.fromCDN(`uuid'${TEXT}'`);

    expect(value.toCDN({ appPrefix: false })).toBe(
      "h'019e226f78d878928c9179013e6905e2'"
    );
  });
});

describe("uuid — UUID'...'", () => {
  test('parses UUID app-string into tag 37 over a 16-byte string', () => {
    const value = cbor.fromCDN(`UUID'${TEXT}'`);

    expect(value).toBeInstanceOf(CborTaggedUuidExt);
    expect((value as CborTaggedUuidExt).tag).toBe(37n);
    expect((value as CborTaggedUuidExt).content).toBeInstanceOf(CborByteString);
    expect(
      ((value as CborTaggedUuidExt).content as CborByteString).value
    ).toEqual(BYTES);
    expect(value.toCDN()).toBe(`UUID'${TEXT}'`);
  });

  test('falls back to numeric tag notation when appPrefix is false', () => {
    const value = cbor.fromCDN(`UUID'${TEXT}'`);

    expect(value.toCDN({ appPrefix: false })).toBe(
      "37(h'019e226f78d878928c9179013e6905e2')"
    );
  });

  test('round-trips through CBOR decoding with the extension', () => {
    const encoded = cbor.fromCDN(`UUID'${TEXT}'`).toCBOR();
    const decoded = cbor.fromCBOR(encoded);

    expect(decoded).toBeInstanceOf(CborTaggedUuidExt);
    expect(decoded.toCDN()).toBe(`UUID'${TEXT}'`);
  });

  test('does not claim tag 37 values that are not 16-byte strings', () => {
    const decoded = cbor.fromCDN("37(h'00')");

    expect(decoded).toBeInstanceOf(CborTag);
    expect(decoded).not.toBeInstanceOf(CborTaggedUuidExt);
  });
});

describe('uuid — encoding indicators', () => {
  const HEX = TEXT.replace(/-/g, '');

  test("uuid'...'_1 applies EI to the 16-byte string", () => {
    const value = cbor.fromCDN(`uuid'${TEXT}'_1`);
    expect(value.toCDN()).toBe(`uuid'${TEXT}'_1`);
    expect(bytesToHex(value.toCBOR())).toBe(`590010${HEX}`);
    expect(value.toCDN({ encodingIndicators: 'never' })).toBe(`uuid'${TEXT}'`);
  });

  test("UUID'...'_1 applies EI to tag 37, not the byte string", () => {
    const value = cbor.fromCDN(`UUID'${TEXT}'_1`);
    expect(value.toCDN()).toBe(`UUID'${TEXT}'_1`);
    expect(bytesToHex(value.toCBOR())).toBe(`d9002550${HEX}`);
    expect(value.toCDN({ encodingIndicators: 'never' })).toBe(`UUID'${TEXT}'`);
  });

  test('always emits canonical indicators for bare and tagged UUID', () => {
    expect(
      cbor.fromCDN(`uuid'${TEXT}'`).toCDN({ encodingIndicators: 'always' })
    ).toBe(`uuid'${TEXT}'_i`);
    expect(
      cbor.fromCDN(`UUID'${TEXT}'`).toCDN({ encodingIndicators: 'always' })
    ).toBe(`UUID'${TEXT}'_0`);
  });

  test('non-canonical inner byte-string width falls back to generic tag notation', () => {
    const bytes = hexToBytes(`d825590010${HEX}`);
    const value = cbor.fromCBOR(bytes);
    expect(value.toCDN()).toBe(`37(h'${HEX}'_1)`);
    expect(value.toCBOR()).toEqual(bytes);
  });

  test('generic fallback preserves both non-canonical tag and byte-string widths', () => {
    const bytes = hexToBytes(`d90025590010${HEX}`);
    const value = cbor.fromCBOR(bytes);
    const cdn = `37_1(h'${HEX}'_1)`;

    expect(value.toCDN()).toBe(cdn);
    expect(cbor.fromCDN(cdn).toCBOR()).toEqual(bytes);
    expect(value.toCDN({ encodingIndicators: 'never' })).toBe(`37(h'${HEX}')`);
  });

  test('generic fallback disables nested UUID application notation', () => {
    const inner = new CborUuidExt(BYTES, { encodingWidth: 1 });
    const value = new CborTaggedUuidExt(inner);

    expect(value.toCDN()).toBe(`37(h'${HEX}'_1)`);
    expect(value.toCDN({ encodingIndicators: 'always' })).toBe(
      `37_0(h'${HEX}'_1)`
    );
  });

  test('CBOR decoder preserves non-canonical tag width in UUID notation', () => {
    const bytes = hexToBytes(`d9002550${HEX}`);
    const value = cbor.fromCBOR(bytes);
    expect(value.toCDN()).toBe(`UUID'${TEXT}'_1`);
    expect(value.toCBOR()).toEqual(bytes);
  });
});

describe('uuid — preserveAppPrefix', () => {
  // By design, uuid/UUID regenerate their notation from the resolved bytes
  // on every format() call — so <<...>> normally collapses to '...' even
  // though both spell the same UUID. preserveAppPrefix keeps the original
  // bracketed spelling instead, without changing the parsed node's class
  // (CborUuidExt / CborTaggedUuidExt).

  test("uuid<<'...'>> keeps its bracketed notation when requested", () => {
    const value = cbor.fromCDN(`uuid<<'${TEXT}'>>`);
    expect(value.toCDN({ preserveAppPrefix: true })).toBe(`uuid<<'${TEXT}'>>`);
    // Default output normalises to the uuid'...' form.
    expect(value.toCDN()).toBe(`uuid'${TEXT}'`);
  });

  test("UUID<<'...'>> (tagged) keeps its bracketed notation when requested", () => {
    const value = cbor.fromCDN(`UUID<<'${TEXT}'>>`);
    expect(value.toCDN({ preserveAppPrefix: true })).toBe(`UUID<<'${TEXT}'>>`);
  });

  test('appPrefix:false still wins over preserveAppPrefix', () => {
    const value = cbor.fromCDN(`UUID<<'${TEXT}'>>`);
    expect(value.toCDN({ preserveAppPrefix: true, appPrefix: false })).toBe(
      `37(h'${TEXT.replace(/-/g, '')}')`
    );
  });

  test('keeps a non-canonical uuid/UUID app-string spelling too, not just <<...>>', () => {
    // Uppercase hex is a valid spelling of the same UUID that
    // formatUuidBytes() would normally regenerate as lowercase.
    const value = cbor.fromCDN(`uuid'${TEXT_UPPER}'`);
    expect(value.toCDN({ preserveAppPrefix: true })).toBe(
      `uuid'${TEXT_UPPER}'`
    );
    expect(value.toCDN()).toBe(`uuid'${TEXT}'`);
  });

  test('keeps prefix`...` (backtick app-string) notation when requested', () => {
    const bare = cbor.fromCDN(`uuid\`${TEXT}\``);
    expect(bare.toCDN({ preserveAppPrefix: true })).toBe(`uuid\`${TEXT}\``);
    const tagged = cbor.fromCDN(`UUID\`${TEXT}\``);
    expect(tagged.toCDN({ preserveAppPrefix: true })).toBe(`UUID\`${TEXT}\``);
    // Default output normalises to the single-quoted form.
    expect(bare.toCDN()).toBe(`uuid'${TEXT}'`);
  });

  test('backtick node keeps its dedicated class/identity', () => {
    const value = cbor.fromCDN(`uuid\`${TEXT}\``);
    expect(value).toBeInstanceOf(CborUuidExt);
  });

  test('keeps raw tag notation (37(...)) instead of upgrading to UUID notation', () => {
    const rawTag = `37(h'${TEXT.replace(/-/g, '')}')`;
    const value = cbor.fromCDN(rawTag);
    expect(value.toCDN({ preserveAppPrefix: true })).toBe(rawTag);
    // Default output normalises to the regenerated UUID'...' form.
    expect(value.toCDN()).toBe(`UUID'${TEXT}'`);
  });

  test('appPrefix:false still wins over preserveAppPrefix for raw tag notation', () => {
    const rawTag = `37(h'${TEXT.replace(/-/g, '')}')`;
    const value = cbor.fromCDN(rawTag);
    expect(value.toCDN({ preserveAppPrefix: true, appPrefix: false })).toBe(
      rawTag
    );
  });

  test('raw tag notation node keeps its dedicated class/identity', () => {
    const rawTag = `37(h'${TEXT.replace(/-/g, '')}')`;
    const value = cbor.fromCDN(rawTag);
    expect(value).toBeInstanceOf(CborTaggedUuidExt);
  });
});

describe('uuid — app-sequence form', () => {
  test("uuid<<'...'>> parses byte-string content as UTF-8 UUID text", () => {
    const value = cbor.fromCDN(`uuid<<'${TEXT}'>>`);

    expect(value).toBeInstanceOf(CborUuidExt);
    expect(value.toCDN()).toBe(`uuid'${TEXT}'`);
  });

  test('UUID<<"...">> parses text-string content as tagged UUID', () => {
    const value = cbor.fromCDN(`UUID<<"${TEXT}">>`);

    expect(value).toBeInstanceOf(CborTaggedUuidExt);
    expect(value.toCDN()).toBe(`UUID'${TEXT}'`);
  });

  test("uuid<<'no-dash'>> recovers from no-dash byte-string UUID in non-strict mode", () => {
    const TEXT_NO_DASHES = '019e226f78d878928c9179013e6905e2';
    const warnings: ParseWarning[] = [];
    const value = cbor.fromCDN(`uuid<<'${TEXT_NO_DASHES}'>>`, {
      strict: false,
      onWarning: (w) => warnings.push(w),
      silent: true,
    });

    expect(value).toBeInstanceOf(CborUuidExt);
    expect((value as CborUuidExt).value).toEqual(BYTES);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain(TEXT_NO_DASHES);
  });
});

describe('uuid_as_UUID', () => {
  const cbor = new CBOR({ extensions: [uuid_as_UUID] });

  test("uuid'...' still returns Uint8Array from toJS()", () => {
    const value = cbor.fromCDN(`uuid'${TEXT}'`);

    expect(value).toBeInstanceOf(CborUuidExt);
    expect(value.toJS()).toEqual(BYTES);
  });

  test("UUID'...' returns a UUID object from toJS()", () => {
    const value = cbor.fromCDN(`UUID'${TEXT}'`);

    expect(value).toBeInstanceOf(CborTaggedUuidAsUUIDExt);
    expect(value.toJS()).toBeInstanceOf(UUID);
    expect((value.toJS() as UUID).toString()).toBe(TEXT);
  });

  test("UUID'...' toCDN() still emits UUID'...' notation", () => {
    const value = cbor.fromCDN(`UUID'${TEXT}'`);

    expect(value.toCDN()).toBe(`UUID'${TEXT}'`);
  });

  test('CBOR binary tag 37 decodes to UUID object via toJS()', () => {
    const encoded = new CBOR({ extensions: [uuid] })
      .fromCDN(`UUID'${TEXT}'`)
      .toCBOR();
    const decoded = cbor.fromCBOR(encoded);

    expect(decoded).toBeInstanceOf(CborTaggedUuidAsUUIDExt);
    expect(decoded.toJS()).toBeInstanceOf(UUID);
    expect((decoded.toJS() as UUID).toString()).toBe(TEXT);
  });

  test('fromJS(UUID) round-trips through CBOR', () => {
    const original = new UUID(TEXT);
    const encoded = cbor.fromJS(original).toCBOR();
    const decoded = cbor.fromCBOR(encoded);

    expect(decoded).toBeInstanceOf(CborTaggedUuidAsUUIDExt);
    expect((decoded.toJS() as UUID).toString()).toBe(TEXT);
  });

  test('fromJS(UUID) produces tagged form (tag 37)', () => {
    const item = cbor.fromJS(new UUID(TEXT));

    expect(item).toBeInstanceOf(CborTaggedUuidAsUUIDExt);
    expect(item.toCDN()).toBe(`UUID'${TEXT}'`);
  });

  test('does not claim tag 37 values that are not 16-byte strings', () => {
    const decoded = cbor.fromCDN("37(h'00')");

    expect(decoded).toBeInstanceOf(CborTag);
    expect(decoded).not.toBeInstanceOf(CborTaggedUuidExt);
  });

  test('CBOR decoder preserves non-canonical tag width in UUID notation', () => {
    const HEX = TEXT.replace(/-/g, '');
    const bytes = hexToBytes(`d9002550${HEX}`);
    const value = cbor.fromCBOR(bytes);

    expect(value).toBeInstanceOf(CborTaggedUuidAsUUIDExt);
    expect(value.toCDN()).toBe(`UUID'${TEXT}'_1`);
    expect(value.toCBOR()).toEqual(bytes);
  });

  test('encoding indicators options work with uuid_as_UUID extension', () => {
    const value = cbor.fromCDN(`UUID'${TEXT}'`);

    expect(value.toCDN({ encodingIndicators: 'always' })).toBe(
      `UUID'${TEXT}'_0`
    );
    expect(value.toCDN({ encodingIndicators: 'never' })).toBe(`UUID'${TEXT}'`);
  });
});

describe('uuid — invalid input', () => {
  test.each([
    '019e226f78d878928c9179013e6905e2',
    '019e226f-78d8-7892-8c91-79013e6905e',
    '019e226f-78d8-7892-8c91-79013e6905e22',
    '019e226f-78d8-7892-8c91-79013e6905eg',
  ])('rejects %s (strict mode)', (text) => {
    expect(() => cbor.fromCDN(`uuid'${text}'`)).toThrow(SyntaxError);
  });
});

describe('uuid — strict: false', () => {
  const TEXT_NO_DASHES = '019e226f78d878928c9179013e6905e2';

  test('accepts no-dash UUID with warning and continues parsing', () => {
    const warnings: ParseWarning[] = [];
    const value = cbor.fromCDN(`uuid'${TEXT_NO_DASHES}'`, {
      strict: false,
      onWarning: (w) => warnings.push(w),
      silent: true,
    });

    expect(value).toBeInstanceOf(CborUuidExt);
    expect((value as CborUuidExt).value).toEqual(BYTES);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain(TEXT_NO_DASHES);
  });

  test('accepts no-dash UUID in UUID-tagged form with warning', () => {
    const warnings: ParseWarning[] = [];
    const value = cbor.fromCDN(`UUID'${TEXT_NO_DASHES}'`, {
      strict: false,
      onWarning: (w) => warnings.push(w),
      silent: true,
    });

    expect(value).toBeInstanceOf(CborTaggedUuidExt);
    expect(warnings).toHaveLength(1);
  });

  test.each([
    '019e226f-78d8-7892-8c91-79013e6905e',
    '019e226f-78d8-7892-8c91-79013e6905e22',
    '019e226f-78d8-7892-8c91-79013e6905eg',
  ])(
    'emits warning for %s (UUID class also rejects it) in non-strict mode',
    (text) => {
      const warnings: ParseWarning[] = [];
      const value = cbor.fromCDN(`uuid'${text}'`, {
        strict: false,
        onWarning: (w) => warnings.push(w),
        silent: true,
      });

      expect(warnings).toHaveLength(1);
      expect(warnings[0].message).toContain(text);
      // CDN parser returns an unresolved fallback node when the extension throws
      expect(value.toCDN()).toContain(`uuid'${text}'`);
    }
  );

  const NIL_UUID = '00000000-0000-0000-0000-000000000000';
  const NIL_BYTES = new Uint8Array(16);

  test('uuid<<null>> is accepted as Nil UUID with warning in non-strict mode', () => {
    const warnings: ParseWarning[] = [];
    const value = cbor.fromCDN('uuid<<null>>', {
      strict: false,
      onWarning: (w) => warnings.push(w),
      silent: true,
    });

    expect(value).toBeInstanceOf(CborUuidExt);
    expect((value as CborUuidExt).value).toEqual(NIL_BYTES);
    expect(value.toCDN()).toBe(`uuid'${NIL_UUID}'`);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('null');
  });

  test('UUID<<null>> is accepted as tagged Nil UUID with warning in non-strict mode', () => {
    const warnings: ParseWarning[] = [];
    const value = cbor.fromCDN('UUID<<null>>', {
      strict: false,
      onWarning: (w) => warnings.push(w),
      silent: true,
    });

    expect(value).toBeInstanceOf(CborTaggedUuidExt);
    expect(value.toCDN()).toBe(`UUID'${NIL_UUID}'`);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('null');
  });

  test('uuid<<null>> throws SyntaxError in strict mode (default)', () => {
    expect(() => cbor.fromCDN('uuid<<null>>')).toThrow(SyntaxError);
  });

  test('UUID<<null>> throws SyntaxError in strict mode (default)', () => {
    expect(() => cbor.fromCDN('UUID<<null>>')).toThrow(SyntaxError);
  });

  // BYTES = [0x01, 0x9e, ...] — not valid UTF-8, so treated as raw UUIDBytes
  const BYTES_HEX = '019e226f78d878928c9179013e6905e2';

  test('uuid<<h"...16 raw bytes...">> is accepted with warning in non-strict mode', () => {
    const warnings: ParseWarning[] = [];
    const value = cbor.fromCDN(`uuid<<h'${BYTES_HEX}'>>`, {
      strict: false,
      onWarning: (w) => warnings.push(w),
      silent: true,
    });

    expect(value).toBeInstanceOf(CborUuidExt);
    expect((value as CborUuidExt).value).toEqual(BYTES);
    expect(value.toCDN()).toBe(`uuid'${TEXT}'`);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('bytes');
  });

  test('UUID<<h"...16 raw bytes...">> is accepted as tagged UUID with warning in non-strict mode', () => {
    const warnings: ParseWarning[] = [];
    const value = cbor.fromCDN(`UUID<<h'${BYTES_HEX}'>>`, {
      strict: false,
      onWarning: (w) => warnings.push(w),
      silent: true,
    });

    expect(value).toBeInstanceOf(CborTaggedUuidExt);
    expect(value.toCDN()).toBe(`UUID'${TEXT}'`);
    expect(warnings).toHaveLength(1);
  });

  test('uuid<<h"...raw bytes...">> throws SyntaxError in strict mode (default)', () => {
    expect(() => cbor.fromCDN(`uuid<<h'${BYTES_HEX}'>>`)).toThrow(SyntaxError);
  });
});

describe('uuid — content that is no UUID', () => {
  // Such nodes are never made by the extension itself, but can be constructed
  const short = () => new CborByteString(new Uint8Array(3));

  test('is written in generic notation', () => {
    expect(new CborUuidExt(new Uint8Array(3)).toCDN()).toBe("h'000000'");
    expect(new CborTaggedUuidExt(short()).toCDN()).toBe("37(h'000000')");
    expect(
      new CborTaggedUuidExt(new CborUuidExt(new Uint8Array(3))).toCDN()
    ).toBe("37(h'000000')");
  });
});

describe('uuid — options for the content of 37(...)', () => {
  const HEX = TEXT.replace(/-/g, '');
  const BASE64 = 'AZ4ib3jYeJKMkXkBPmkF4g';

  test('bstrEncoding applies when UUID notation is not possible', () => {
    const value = cbor.fromCDN(`37(h'${HEX}'_1)`);
    expect(value.toCDN({ bstrEncoding: 'base64' })).toBe(
      `37(b64'${BASE64}'_1)`
    );
    expect(value.toCDN({ bstrEncoding: 'base64' })).toBe(
      new CBOR().fromCDN(`37(h'${HEX}'_1)`).toCDN({ bstrEncoding: 'base64' })
    );
  });

  test('itemOptions is given the path of the content', () => {
    const paths: (readonly unknown[])[] = [];
    const value = cbor.fromCDN(`{"a": [37(h'${HEX}'_1)]}`);
    const cdn = value.toCDN({
      itemOptions: (_item, ctx) => {
        if (!(ctx.parent instanceof CborTaggedUuidExt)) return undefined;
        paths.push(ctx.path);
        return { bstrEncoding: 'base64' };
      },
    });
    expect(paths).toEqual([['a', 0]]);
    expect(cdn).toBe(`{"a":[37(b64'${BASE64}'_1)]}`);
  });
});

describe('uuid — byte strings in an app-sequence', () => {
  test.each(["uuid<<h'ff'>>", "UUID<<h'ff'>>"])(
    '%s that is not UTF-8 is a SyntaxError',
    (text) => {
      expect(() => cbor.fromCDN(text)).toThrow(SyntaxError);
      expect(() => cbor.fromCDN(text)).toThrow(/not valid UTF-8/);
    }
  );

  test('a leading U+FEFF is not dropped silently', () => {
    // As for the same text in a text string
    for (const text of [
      `uuid<<'\\ufeff${TEXT}'>>`,
      `uuid<<"\\ufeff${TEXT}">>`,
    ]) {
      expect(() => cbor.fromCDN(text)).toThrow(/non-standard UUID format/);
      const warnings: ParseWarning[] = [];
      const value = cbor.fromCDN(text, {
        strict: false,
        onWarning: (w) => warnings.push(w),
        silent: true,
      });
      expect((value as CborUuidExt).value).toEqual(BYTES);
      expect(warnings).toHaveLength(1);
    }
  });
});

describe('uuid — ToJSOptions.extensions', () => {
  const parse = (extension: typeof uuid): CborItem =>
    new CBOR({ extensions: [extension] }).fromCDN(
      `[UUID'${TEXT}', uuid'${TEXT}']`
    );

  test('uuid_as_UUID gives UUID objects for nodes parsed with uuid', () => {
    const [tagged, bare] = parse(uuid).toJS({
      extensions: [uuid_as_UUID],
    }) as unknown[];
    expect(tagged).toBeInstanceOf(UUID);
    expect(String(tagged)).toBe(TEXT);
    expect(bare).toEqual(BYTES);
  });

  test('uuid gives the same as parsing with it for nodes of uuid_as_UUID', () => {
    for (const stripTags of [false, true]) {
      const result = parse(uuid_as_UUID).toJS({
        extensions: [uuid],
        stripTags,
      }) as unknown[];
      const expected = parse(uuid).toJS({ stripTags }) as unknown[];
      expect(result).toEqual(expected);
      expect(result[0]).toBeInstanceOf(Uint8Array);
      expect(Tag.get(result[0])).toBe(stripTags ? undefined : 37n);
    }
  });
});

// Needs the `node` parameter that decideTaggedAppSeqRendering() has since the
// version after 0.27.3. Drop the condition once that is the minimum version.
describe.skipIf(decideTaggedAppSeqRendering.length < 6)(
  'uuid — source that no longer fits the node',
  () => {
    const HEX = TEXT.replace(/-/g, '');
    const CHANGED = `ff${TEXT.slice(2)}`;

    test.each([
      [`uuid<<"${TEXT}">>`, `uuid'${CHANGED}'`],
      [`UUID<<"${TEXT}">>`, `UUID'${CHANGED}'`],
      [`37(h'${HEX}')`, `37(h'${CHANGED.replace(/-/g, '')}')`],
    ])('%s with changed bytes', (text, expected) => {
      const value = cbor.fromCDN(text);
      const bytes = value instanceof CborTag ? value.content : value;
      (bytes as CborByteString).value[0] = 0xff;
      expect(value.toCDN({ preserveAppPrefix: true })).toBe(expected);
    });

    test('37(...) with a changed width of the byte string', () => {
      const value = cbor.fromCDN(`37(h'${HEX}')`) as CborTaggedUuidExt;
      (value.content as CborByteString).encodingWidth = 1;
      expect(value.toCDN({ preserveAppPrefix: true })).toBe(`37(h'${HEX}'_1)`);
    });

    test('comments keep a notation that has a place for them', () => {
      const options = { preserveComments: true, indent: 2 } as const;
      expect(
        cbor.fromCDN(`37(/x/ h'${HEX}' /y/)`, options).toCDN(options)
      ).toBe(`37(\n  /x/ h'${HEX}' /y/\n)`);
      expect(
        cbor.fromCDN(`uuid<</x/ "${TEXT}" /y/>>`, options).toCDN(options)
      ).toBe(`uuid<</x/ "${TEXT}" /y/>>`);
    });
  }
);
