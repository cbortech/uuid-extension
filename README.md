# @cbortech/uuid-extension

UUID application-string extension for [@cbortech/cbor](https://www.npmjs.com/package/@cbortech/cbor).

[@cbortech/cbor](https://www.npmjs.com/package/@cbortech/cbor) is a TypeScript library for converting between [CBOR](https://www.rfc-editor.org/rfc/rfc8949.html), [CDN](https://datatracker.ietf.org/doc/draft-ietf-cbor-edn-literals/), and JavaScript values.

The playground is published at https://cbor.tech/cbor/.

This extension uses the CBOR UUID tag number 37.

It defines `uuid'...'` for a bare 16-byte byte string and `UUID'...'` for CBOR
tag 37 over that byte string. See
[docs/cdn-uuid-notation.md](docs/cdn-uuid-notation.md) for the full notation
specification.

## Installation

```bash
npm install @cbortech/cbor @cbortech/uuid-extension
```

## Usage

### uuid extension

```ts
import { CBOR } from '@cbortech/cbor';
import { uuid } from '@cbortech/uuid-extension';

const cbor = new CBOR({ extensions: [uuid] });

// Parse CDN containing UUID values.
const document = cbor.parse(`{
  "id": uuid'019e226f-78d8-7892-8c91-79013e6905e2',
  "taggedId": UUID'019e312c-ec71-76f6-a959-fa3acc220b55'
}`);
// document.id is a bare Uint8Array.
// document.taggedId is tag 37 over a Uint8Array.

// Convert CDN containing a UUID value into CBOR.
const tagged = cbor.compile("UUID'019e226f-78d8-7892-8c91-79013e6905e2'");
// tagged is CBOR binary data stored as a Uint8Array.
// Inspect the encoded CBOR value with toHex():
console.log(cbor.toHex(tagged));
// D8 25                                                  -- Tag 37
//    50 01 9E 22 6F 78 D8 78 92 8C 91 79 01 3E 69 05 E2  -- h'019e226f78d878928c9179013e6905e2'

// Format CDN with tag 37 as UUID'...'.
console.log(cbor.format("37(h'019e226f78d878928c9179013e6905e2')"));
// UUID'019e226f-78d8-7892-8c91-79013e6905e2'
```

### uuid_as_UUID extension

The `uuid_as_UUID` extension converts `UUID'...'` and `37(h'...')` to `UUID` objects from [@cbortech/uuid](https://www.npmjs.com/package/@cbortech/uuid).

```ts
import { CBOR } from '@cbortech/cbor';
import { uuid_as_UUID } from '@cbortech/uuid-extension';
import { UUID } from '@cbortech/uuid';

const cbor = new CBOR({ extensions: [uuid_as_UUID] });

// UUID'...' values become UUID objects via parse().
const value = cbor.parse("UUID'019e226f-78d8-7892-8c91-79013e6905e2'");
console.log(value instanceof UUID); // true
if (value instanceof UUID) console.log(value.parse());
// { ver: 7, unix_ts_ms: 1778694191320, rand_a: 2194, var: 'RFC4122', rand_b: ...n }

// stringify() emits UUID'...' notation.
console.log(cbor.stringify(value)); // UUID'019e226f-78d8-7892-8c91-79013e6905e2'

// 37(h'...') notation is also converted to a UUID object.
const value2 = cbor.parse("37(h'019e226f78d878928c9179013e6905e2')");
console.log(cbor.stringify(value2)); // UUID'019e226f-78d8-7892-8c91-79013e6905e2'

// UUID objects are encoded as tag 37 over a 16-byte string.
const encoded = cbor.encode(new UUID('019e226f-78d8-7892-8c91-79013e6905e2'));
console.log(cbor.fromCBOR(encoded).toCDN()); // UUID'019e226f-78d8-7892-8c91-79013e6905e2'

// Untagged uuid'...' values still produce Uint8Array via toJS().
const bare = cbor.fromCDN("uuid'019e226f-78d8-7892-8c91-79013e6905e2'");
console.log(bare.toJS()); // Uint8Array
```

`toJS()` can also switch between the two for a document that is already parsed
(with `@cbortech/cbor` 0.27.1 or later):

```ts
import { CBOR } from '@cbortech/cbor';
import { uuid, uuid_as_UUID } from '@cbortech/uuid-extension';

const item = CBOR.fromCDN("UUID'019e226f-78d8-7892-8c91-79013e6905e2'", {
  extensions: [uuid],
});
item.toJS(); // Uint8Array
item.toJS({ extensions: [uuid_as_UUID] }); // UUID object
```

## CDN Forms

- `uuid'019e226f-78d8-7892-8c91-79013e6905e2'` produces a bare 16-byte string.
- `UUID'019e226f-78d8-7892-8c91-79013e6905e2'` produces tag 37 over the 16-byte string.
- Raw string forms such as ``uuid`019e226f-78d8-7892-8c91-79013e6905e2` `` are also supported.
- App-sequence forms such as `uuid<<"019e226f-78d8-7892-8c91-79013e6905e2">>` are also supported.

UUID text is validated as the canonical 8-4-4-4-12 hexadecimal form. Uppercase hexadecimal input is accepted and serialized back as lowercase canonical text.

See [docs/cdn-uuid-notation.md](docs/cdn-uuid-notation.md) for the complete
rules.

## License

Apache-2.0
