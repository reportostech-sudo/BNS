export function validateFuelInvoice(photo) {
  if (photo == null) return null;
  const fail = () => {
    throw Object.assign(Error('Attach a valid JPG, PNG or WebP invoice photo up to 3 MB'), {
      status: 400,
    });
  };
  if (typeof photo.data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(photo.data)) fail();
  const bytes = Buffer.from(photo.data, 'base64');
  if (!bytes.length || bytes.length > 3 * 1024 * 1024) fail();
  let type;
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) type = 'image/jpeg';
  else if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    type = 'image/png';
  else if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
    type = 'image/webp';
  else fail();
  return {
    name: String(photo.name || 'Fuel invoice').slice(0, 160),
    type,
    data: bytes.toString('base64'),
  };
}
