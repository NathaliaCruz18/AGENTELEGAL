const DEFAULT_DOCX_NAME = "arxatec-word-document.docx";

function readAllSlices(file: Office.File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const chunks: ArrayBuffer[] = [];
    let sliceIndex = 0;

    const readNext = (): void => {
      file.getSliceAsync(sliceIndex, (sliceResult) => {
        if (sliceResult.status !== Office.AsyncResultStatus.Succeeded) {
          file.closeAsync();
          reject(new Error(sliceResult.error?.message ?? "No se pudo leer el documento Word."));
          return;
        }

        chunks.push(sliceResult.value.data);
        sliceIndex += 1;

        if (sliceIndex < file.sliceCount) {
          readNext();
          return;
        }

        file.closeAsync();
        const totalBytes = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
        const merged = new Uint8Array(totalBytes);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(new Uint8Array(chunk), offset);
          offset += chunk.byteLength;
        }
        resolve(merged.buffer);
      });
    };

    readNext();
  });
}

/**
 * Exporta el documento activo como .docx (OOXML comprimido) vía Office.js.
 */
export async function exportWordDocumentAsDocx(): Promise<{ buffer: ArrayBuffer; fileName: string }> {
  return new Promise((resolve, reject) => {
    Office.context.document.getFileAsync(
      Office.FileType.Compressed,
      { sliceSize: 4 * 1024 * 1024 },
      (result) => {
        if (result.status !== Office.AsyncResultStatus.Succeeded) {
          reject(new Error(result.error?.message ?? "getFileAsync falló al exportar el documento."));
          return;
        }

        void readAllSlices(result.value)
          .then((buffer) => {
            const url = Office.context.document.url ?? "";
            const fromUrl = url.split(/[/\\]/).pop();
            const fileName =
              fromUrl && /\.docx$/i.test(fromUrl) ? fromUrl : DEFAULT_DOCX_NAME;
            resolve({ buffer, fileName });
          })
          .catch(reject);
      },
    );
  });
}
