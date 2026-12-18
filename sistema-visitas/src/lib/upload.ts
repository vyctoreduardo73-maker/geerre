'use client';
import { api, ClientError } from './client';
import { MAX_UPLOAD_BYTES } from './constants';

// Reduz fotos grandes antes do envio (economiza dados móveis e espaço no banco)
export async function compressImage(file: File, max = 1600, quality = 0.8): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch { return file; }
}

export async function uploadFiles(appointmentId: string, files: File[]) {
  if (!files.length) return [];
  const form = new FormData();
  for (const f of files) {
    const c = await compressImage(f);
    if (c.size > MAX_UPLOAD_BYTES) throw new ClientError(`"${f.name}" ultrapassa 10 MB.`, 413);
    form.append('files', c);
  }
  return api(`/api/appointments/${appointmentId}/attachments`, { form });
}

export const ACCEPT = 'image/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt';
