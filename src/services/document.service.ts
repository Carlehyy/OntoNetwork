/**
 * 文档转 Markdown/纯文本，对应原版 app/services/document_service.py（原版用 Python 的 markitdown）。
 *
 * 设计要点（容错 / 降级）：
 *   - 纯文本 (txt/md) 与 csv 直接读取，零依赖、永不失败。
 *   - docx / pdf / xlsx 各自用专门的库解析，且**每个库都在 try/catch 中按需加载**：
 *     某个库缺失或解析报错时，不会让上传失败，而是返回一段友好的占位文本，
 *     说明哪个文件没能提取（其余文件照常参与抽取）。
 *   - 未支持的类型（如 pptx、图片）同样返回占位文本而非抛错。
 *
 * 返回值始终是字符串：成功为文本内容，失败为 `[文件转换失败: ...]` 之类的占位说明，
 * 与原版 markitdown 失败时的行为一致。
 */
import fs from 'node:fs';
import path from 'node:path';

function readText(filePath: string): string {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch (e) {
    return `[文本读取失败: ${e instanceof Error ? e.message : String(e)}]`;
  }
}

/** CSV → Markdown 表格（与原版逐行同样的处理）*/
function csvToMarkdown(filePath: string): string {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    const lines = content.split(/\r?\n/);
    if (lines.length === 0 || (lines.length === 1 && lines[0] === '')) return '';
    const header = lines[0];
    const sep = new Array(header.split(',').length).fill('---').join('|');
    const md: string[] = ['| ' + header.split(',').join(' | ') + ' |', '| ' + sep + ' |'];
    for (const row of lines.slice(1)) {
      if (row === '') continue;
      md.push('| ' + row.split(',').join(' | ') + ' |');
    }
    return md.join('\n');
  } catch (e) {
    return `[CSV 读取失败: ${e instanceof Error ? e.message : String(e)}]`;
  }
}

async function docxToText(filePath: string): Promise<string> {
  try {
    const mammoth = (await import('mammoth')).default;
    const result = await mammoth.extractRawText({ path: filePath });
    return result.value || '';
  } catch (e) {
    return `[Word 文档解析失败（可运行 npm install mammoth 修复）: ${e instanceof Error ? e.message : String(e)}]`;
  }
}

async function pdfToText(filePath: string): Promise<string> {
  try {
    const pdfParse = (await import('pdf-parse')).default;
    const buffer = fs.readFileSync(filePath);
    const data = await pdfParse(buffer);
    return data.text || '';
  } catch (e) {
    return `[PDF 解析失败（可运行 npm install pdf-parse 修复）: ${e instanceof Error ? e.message : String(e)}]`;
  }
}

async function xlsxToText(filePath: string): Promise<string> {
  try {
    const XLSX = await import('xlsx');
    const wb = XLSX.readFile(filePath);
    const parts: string[] = [];
    for (const sheetName of wb.SheetNames) {
      const ws = wb.Sheets[sheetName];
      const csv = XLSX.utils.sheet_to_csv(ws);
      if (csv.trim()) parts.push(`# ${sheetName}\n${csv}`);
    }
    return parts.join('\n\n');
  } catch (e) {
    return `[Excel 解析失败（可运行 npm install xlsx 修复）: ${e instanceof Error ? e.message : String(e)}]`;
  }
}

/**
 * 把上传的文件转换为可供 LLM 使用的文本。
 * @param filePath 磁盘上的文件路径
 * @param mimeType MIME 类型（可能为空）
 */
export async function convertToMarkdown(filePath: string, mimeType: string): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();
  const mime = (mimeType || '').toLowerCase();

  // 纯文本
  if (ext === '.md' || ext === '.txt' || mime.includes('text/plain') || mime.includes('text/markdown')) {
    return readText(filePath);
  }

  // CSV
  if (ext === '.csv' || mime.includes('csv')) {
    return csvToMarkdown(filePath);
  }

  // Word
  if (ext === '.docx' || mime.includes('wordprocessingml') || mime === 'application/msword') {
    return docxToText(filePath);
  }

  // PDF
  if (ext === '.pdf' || mime.includes('pdf')) {
    return pdfToText(filePath);
  }

  // Excel
  if (ext === '.xlsx' || ext === '.xls' || mime.includes('spreadsheetml') || mime.includes('ms-excel')) {
    return xlsxToText(filePath);
  }

  // 其它（pptx / 图片等）：尝试当文本读，读不出则给占位说明（与 markitdown 失败时一致）
  if (mime.includes('text')) {
    return readText(filePath);
  }
  return `[暂不支持自动提取文本的文件类型（${ext || mime || '未知'}），文件已保存但未参与抽取]`;
}
