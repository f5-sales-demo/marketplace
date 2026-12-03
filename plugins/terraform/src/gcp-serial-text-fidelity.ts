export interface GcpSerialTextFidelity {
  readonly representation: 'provider-decoded-utf8';
  readonly providerWindowBytes: string;
  readonly returnedTextUtf8Bytes: number;
  readonly replacementCodePoints: number;
  readonly offsetContentLengthsMatch: boolean;
  readonly rawConsoleByteEquivalenceVerified: false;
}

/** The provider's byte offsets and its JSON text are distinct representations.
 * UTF-8 replacement can expand a one- or two-byte invalid subsequence to three
 * bytes. Preserve that bounded discrepancy without claiming original bytes. */
export function inspectGcpSerialTextFidelity(start: string, next: string, contents: string): GcpSerialTextFidelity {
  const window = BigInt(next) - BigInt(start);
  const bytes = Buffer.byteLength(contents);
  let replacements = 0;
  for (const character of contents) if (character === '�') replacements++;
  const expansion = BigInt(bytes) - window;
  if (window < 0n || expansion < 0n || expansion > BigInt(replacements * 2))
    throw new Error('Original serial window and provider text differ without bounded replacement evidence');
  return Object.freeze({
    representation: 'provider-decoded-utf8',
    providerWindowBytes: window.toString(),
    returnedTextUtf8Bytes: bytes,
    replacementCodePoints: replacements,
    offsetContentLengthsMatch: expansion === 0n,
    rawConsoleByteEquivalenceVerified: false,
  });
}
