import {
  type CborExtension,
  type EncodingWidth,
  type ToCDNOptions,
  type ToJSOptions,
} from '@cbortech/cbor';
import {
  resolveEiSuffix,
  canonicalEncodingWidth,
  decideTaggedAppSeqRendering,
  adjustRawAppSeqSource,
  adjustAppSeqIndicator,
  type AppSeqRenderDecision,
} from '@cbortech/cbor/cdn';
import {
  CborByteString,
  CborSimple,
  CborTag,
  CborTextString,
  type CborItem,
} from '@cbortech/cbor/ast';
import { UUID } from '@cbortech/uuid';

const PREFIX_UUID = 'uuid';
const PREFIX_UUID_TAGGED = 'UUID';
const TAG_UUID = 37n;
const UUID_LENGTH = 16;
const SIMPLE_NULL = 22;
const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// `ignoreBOM: true` keeps a U+FEFF at the start, which is content here
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

type OnError = (msg: string) => void;

// ─── Parsing ──────────────────────────────────────────────────────────────────

/** Report input that is not valid, but whose meaning is clear. */
function reportViolation(msg: string, onError: OnError | undefined): void {
  if (!onError) throw new SyntaxError(msg);
  onError(msg);
}

function parseUuidString(str: string, onError?: OnError): Uint8Array {
  let parsed: UUID;
  try {
    parsed = new UUID(str);
  } catch {
    throw new SyntaxError(`uuid: invalid UUID: ${JSON.stringify(str)}`);
  }
  // The UUID class also takes other spellings, e.g. without dashes
  if (!UUID_RE.test(str))
    reportViolation(
      `uuid: non-standard UUID format: ${JSON.stringify(str)}`,
      onError
    );
  return parsed.toBytes();
}

function tryDecodeUtf8(bytes: Uint8Array): string | undefined {
  try {
    return utf8.decode(bytes);
  } catch {
    return undefined;
  }
}

/** The bytes of the UUID that `prefix<<...>>` stands for. */
function parseUuidItems(
  prefix: string,
  items: readonly CborItem[],
  onError?: OnError
): Uint8Array {
  if (items.length !== 1)
    throw new SyntaxError(`${prefix}<<...>>: expected exactly one item`);
  const item = items[0];

  if (item instanceof CborTextString)
    return parseUuidString(item.value, onError);
  if (item instanceof CborByteString) {
    const text = tryDecodeUtf8(item.value);
    if (text !== undefined) return parseUuidString(text, onError);
    if (item.value.length !== UUID_LENGTH)
      throw new SyntaxError(`${prefix}<<...>>: byte string is not valid UTF-8`);
    reportViolation(
      `${prefix}<<bytes>>: byte string is not a valid UTF-8 UUID string`,
      onError
    );
    return new Uint8Array(item.value);
  }
  if (item instanceof CborSimple && item.value === SIMPLE_NULL) {
    reportViolation(
      `${prefix}<<null>>: expected a text string or byte string`,
      onError
    );
    return new Uint8Array(UUID_LENGTH);
  }
  throw new SyntaxError(
    `${prefix}<<...>>: expected a text string or byte string`
  );
}

// ─── Rendering ────────────────────────────────────────────────────────────────

/**
 * With the node as the last argument, the source of a node that was changed
 * after parsing, or whose comments have no place in `UUID'…'`, isn't used.
 * @cbortech/cbor has that parameter since the version after 0.27.3; older
 * ones ignore it.
 */
const decideRendering: (
  ...args: [...Parameters<typeof decideTaggedAppSeqRendering>, node?: CborItem]
) => AppSeqRenderDecision = decideTaggedAppSeqRendering;

/**
 * Write `node` with its preserved source as far as the options ask for that,
 * or else as `prefix'…'`. Returns `undefined` when the caller has to write it
 * in the generic notation of its type.
 *
 * @param tagSource - `ednSource` of a tag node, which tells that the source
 *   was `37(...)`.
 * @param bytes - What to write between the quotes, or `undefined` if the node
 *   has a content that `prefix'…'` can't stand for.
 */
function renderUuid(
  node: CborUuidExt | CborTaggedUuidExt,
  options: ToCDNOptions | undefined,
  tagSource: string | undefined,
  prefix: string,
  canonicalWidth: () => EncodingWidth,
  bytes: Uint8Array | undefined
): string | undefined {
  if (options?.appPrefix === false) return undefined;
  const source = node.appSeqSource;
  const decision = decideRendering(
    options,
    source,
    tagSource,
    node.appSeqSourceFeatures,
    node.appSeqEncodingEditsComplete,
    node
  );
  if (decision === 'structural') return undefined;
  if (decision === 'verbatim') return source!;
  if (decision === 'source')
    return adjustRawAppSeqSource(
      source!,
      options,
      node.appSeqComments,
      node.appSeqEncodingEdits
    );

  if (bytes?.length !== UUID_LENGTH) return undefined;
  const indicator = resolveEiSuffix(
    options,
    node.encodingWidth,
    canonicalWidth
  );
  return decision === 'adjusted'
    ? adjustAppSeqIndicator(
        source!,
        indicator,
        options,
        node.appSeqInnerEnd,
        node.appSeqComments
      )
    : `${prefix}'${new UUID(bytes).toString()}'${indicator}`;
}

// ─── CborItem subclasses ──────────────────────────────────────────────────────

/** Bare 16-byte string whose toCDN() emits uuid'…' notation. */
export class CborUuidExt extends CborByteString {
  override _toCDN(
    options: ToCDNOptions | undefined,
    depth: number,
    path?: readonly unknown[]
  ): string {
    return (
      renderUuid(
        this,
        options,
        undefined,
        PREFIX_UUID,
        () => canonicalEncodingWidth(BigInt(this.value.length)),
        this.value
      ) ?? super._toCDN(options, depth, path)
    );
  }
}

/** CBOR tag(37, bytes) whose toCDN() emits UUID'…' notation. */
export class CborTaggedUuidExt extends CborTag {
  constructor(
    content: CborByteString,
    options?: { encodingWidth?: EncodingWidth }
  ) {
    super(TAG_UUID, content, options);
  }

  override _toCDN(
    options: ToCDNOptions | undefined,
    depth: number,
    path?: readonly unknown[]
  ): string {
    const { content } = this;
    // UUID'…'_N controls the width of tag 37, so the notation can't express a
    // non-canonical head of the byte string.
    const bytes =
      content instanceof CborByteString && content.encodingWidth === undefined
        ? content.value
        : undefined;
    const text = renderUuid(
      this,
      options,
      this.ednSource,
      PREFIX_UUID_TAGGED,
      () => canonicalEncodingWidth(TAG_UUID),
      bytes
    );
    if (text !== undefined) return text;
    // Without `appPrefix: false` a CborUuidExt would switch to uuid'…'. Other
    // contents are left alone, as that also turns off `bstrEncoding`.
    const generic =
      bytes === undefined &&
      content instanceof CborUuidExt &&
      !options?.preserveAppPrefix;
    return super._toCDN(
      generic ? { ...options, appPrefix: false } : options,
      depth,
      path
    );
  }
}

/** CBOR tag(37, bytes) whose toJS() returns a `UUID` object. */
export class CborTaggedUuidAsUUIDExt extends CborTaggedUuidExt {
  override _toJS(_options?: ToJSOptions): UUID {
    return new UUID((this.content as CborByteString).value);
  }
}

/**
 * `CborExtension.toJS()` hook, which lets `ToJSOptions.extensions` choose
 * between `UUID` objects and bytes, whichever variant the node was parsed with.
 * @cbortech/cbor calls it since 0.27.1.
 */
function uuidToJSHook(useUUID: boolean): NonNullable<CborExtension['toJS']> {
  return (item, options) => {
    if (useUUID)
      return item instanceof CborTaggedUuidExt
        ? { value: new UUID((item.content as CborByteString).value) }
        : undefined;
    // All others are converted to bytes without the hook
    if (!(item instanceof CborTaggedUuidAsUUIDExt)) return undefined;
    const plain = { ...options, itemOptions: undefined, extensions: undefined };
    return { value: CborTag.prototype._toJS.call(item, plain) };
  };
}

// ─── Extension ────────────────────────────────────────────────────────────────

/**
 * Create a uuid/UUID CborExtension.
 *
 * - `createUuidExtension()` — toJS() of tagged UUIDs returns the bytes.
 * - `createUuidExtension({ jsUUID: true })` — toJS() of tagged UUIDs returns a
 *   `UUID` object, and fromJS() converts `UUID` objects to tagged UUIDs.
 */
export function createUuidExtension(options?: {
  jsUUID?: boolean;
}): CborExtension {
  const useUUID = options?.jsUUID ?? false;
  const TaggedNode = useUUID ? CborTaggedUuidAsUUIDExt : CborTaggedUuidExt;

  const build = (prefix: string, bytes: Uint8Array): CborItem =>
    prefix === PREFIX_UUID_TAGGED
      ? new TaggedNode(new CborByteString(bytes))
      : new CborUuidExt(bytes);

  const ext: CborExtension = {
    appStringPrefixes: [PREFIX_UUID, PREFIX_UUID_TAGGED],
    tagNumbers: [TAG_UUID],
    // uuid/UUID results always have a dedicated subclass (CborUuidExt /
    // CborTaggedUuidExt) that regenerates its notation by default;
    // 'optional' preserves the source spelling only when
    // ToCDNOptions.preserveAppPrefix is set, without changing the
    // returned node's class/identity.
    preserveAppSeqSource: 'optional',

    toJS: uuidToJSHook(useUUID),

    parseAppString(prefix, content, onError) {
      return build(prefix, parseUuidString(content, onError));
    },

    parseAppSequence(prefix, items, onError) {
      return build(prefix, parseUuidItems(prefix, items, onError));
    },

    parseTag(tag, value) {
      return tag === TAG_UUID &&
        value instanceof CborByteString &&
        value.value.length === UUID_LENGTH
        ? new TaggedNode(value)
        : undefined;
    },
  };

  if (useUUID) {
    ext.fromJS = (value) =>
      value instanceof UUID
        ? new TaggedNode(new CborByteString(value.toBytes()))
        : undefined;
    ext.isJSType = (value): value is UUID => value instanceof UUID;
  }

  return ext;
}

export const uuid: CborExtension = createUuidExtension();

export const uuid_as_UUID: CborExtension = createUuidExtension({
  jsUUID: true,
});

export default uuid;
