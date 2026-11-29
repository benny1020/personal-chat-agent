import { readFile } from "node:fs/promises";
import { z } from "zod";
import { PDFDocument, PDFTextField, PDFDropdown, PDFCheckBox } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
export const fileLimit = 8 * 1024 * 1024;
const entry = z.uuid();
export const pdfCatalog = [
  {
    id: "pdf_fields",
    title: "PDF 입력란 확인",
    scope: "현재 공간의 PDF 양식",
    initial: "auto",
  },
  {
    id: "pdf_fill",
    title: "PDF 양식 작성",
    scope: "원본을 보존하고 새 PDF 저장",
    initial: "ask",
  },
];
function type(field) {
  if (field instanceof PDFTextField) return "text";
  if (field instanceof PDFDropdown) return "choice";
  if (field instanceof PDFCheckBox) return "check";
}
export function documentTools(storage) {
  async function load(id) {
    const { bytes, mime } = storage.file(id);
    if (mime !== "application/pdf") throw Error("PDF 문서를 선택해 주세요.");
    return PDFDocument.load(bytes);
  }
  return [
    {
      name: "pdf_fields",
      description: "보관함 PDF의 실제 양식 이름과 선택 가능 값을 확인한다.",
      parameters: z.object({ file: entry }),
      run: async ({ file }) => {
        const doc = await load(file);
        return doc
          .getForm()
          .getFields()
          .filter((f) => type(f))
          .slice(0, 120)
          .map((f) => ({
            name: f.getName(),
            type: type(f),
            options: f instanceof PDFDropdown ? f.getOptions() : undefined,
          }));
      },
    },
    {
      name: "pdf_fill",
      title: "PDF 작성",
      description:
        "기존 PDF의 양식 필드를 채워 별도 파일로 보관한다. 체크박스는 true/false. 서명과 스캔 이미지는 지원하지 않는다.",
      parameters: z.object({
        file: entry,
        title: z.string().trim().min(1).max(100),
        fields: z
          .array(
            z.object({
              name: z.string().max(200),
              value: z.string().max(1000),
            }),
          )
          .min(1)
          .max(80),
      }),
      summary: (a) =>
        [a.title, ...a.fields.map((f) => f.name + " · " + f.value)].join("\n"),
      run: async ({ file, title, fields }) => {
        const doc = await load(file),
          form = doc.getForm();
        for (const { name, value } of fields) {
          const field = form.getField(name);
          if (field instanceof PDFTextField) field.setText(value);
          else if (
            field instanceof PDFDropdown &&
            field.getOptions().includes(value)
          )
            field.select(value);
          else if (
            field instanceof PDFCheckBox &&
            ["true", "false"].includes(value)
          )
            value === "true" ? field.check() : field.uncheck();
          else throw Error("지원하는 PDF 입력란과 값을 확인해 주세요.");
        }
        if (fields.some((f) => /[^\x20-\x7e\r\n]/.test(f.value))) {
          doc.registerFontkit(fontkit);
          const font = await readFile(
            process.env.JJOKJI_PDF_FONT ||
              "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
          );
          form.updateFieldAppearances(
            await doc.embedFont(font, { subset: true }),
          );
        }
        return storage.saveFile(title, await doc.save());
      },
    },
  ];
}
export async function validatePDF(data) {
  if (
    !data.length ||
    data.length > fileLimit ||
    !data.subarray(0, 5).equals(Buffer.from("%PDF-"))
  )
    throw Error("8MB 이하 PDF를 선택해 주세요.");
  await PDFDocument.load(data);
}

export async function validateFile(bytes, mime) {
  if (mime === "application/pdf") return validatePDF(bytes);
  if (
    !["image/png", "image/jpeg"].includes(mime) ||
    bytes.length > fileLimit ||
    !bytes.length
  )
    throw Error("8MB 이하 PDF·PNG·JPEG를 선택해 주세요.");
  const imageBounds = (w, h) => {
    if (!w || !h || w * h > 24000000)
      throw Error("2,400만 화소 이하 이미지를 선택해 주세요.");
  };
  const doc = await PDFDocument.create();
  if (mime === "image/png") {
    if (
      bytes.length < 33 ||
      bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
      bytes.toString("ascii", 12, 16) !== "IHDR"
    )
      throw Error("PNG 형식을 확인해 주세요.");
    imageBounds(bytes.readUInt32BE(16), bytes.readUInt32BE(20));
    await doc.embedPng(bytes);
  } else {
    if (
      bytes[0] !== 0xff ||
      bytes[1] !== 0xd8 ||
      bytes.at(-2) !== 0xff ||
      bytes.at(-1) !== 0xd9
    )
      throw Error("JPEG 형식을 확인해 주세요.");
    const img = await doc.embedJpg(bytes);
    imageBounds(img.width, img.height);
  }
}
