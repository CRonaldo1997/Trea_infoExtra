import json
import os
import base64
import fitz
import asyncio
import re
import difflib
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session, select
from database import get_session
from models import User, File, Schema, ExtractionResult, ModelConfig
from routers.auth import get_current_user
from openai import OpenAI, AsyncOpenAI
from starlette.concurrency import run_in_threadpool
from rapidocr import RapidOCR
from concurrent.futures import ThreadPoolExecutor, as_completed
from PIL import Image

router = APIRouter(prefix="/extraction", tags=["extraction"])

# Per-user semaphore map to isolate concurrency across users
_user_semaphores: dict[int, asyncio.Semaphore] = {}
def _get_user_sem(user_id: int) -> asyncio.Semaphore:
    sem = _user_semaphores.get(user_id)
    if sem is None:
        sem = asyncio.Semaphore(10)
        _user_semaphores[user_id] = sem
    return sem

@router.post("/extract/{file_id}")
async def extract_info(
    file_id: int,
    schema_id: Optional[int] = None,
    custom_schema: Optional[str] = None,  # JSON string if schema_id is not provided
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    # 1. Get File
    file = session.get(File, file_id)
    if not file or file.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail="File not found")

    # Delete existing extraction results for this file to avoid duplicates
    existing_results = session.exec(select(ExtractionResult).where(ExtractionResult.file_id == file_id)).all()
    for res in existing_results:
        session.delete(res)
    session.commit()

    # Update status to processing
    file.status = "processing"
    session.add(file)
    session.commit()
    session.refresh(file)

    try:
        # 2. Get Schema
        schema_content = None
        if schema_id:
            schema = session.get(Schema, schema_id)
            if not schema or schema.owner_id != current_user.id:
                raise HTTPException(status_code=404, detail="Schema not found")
            schema_content = schema.content
        elif custom_schema:
            schema_content = custom_schema
        else:
            raise HTTPException(status_code=400, detail="Either schema_id or custom_schema must be provided")

        try:
            schema_data = json.loads(schema_content)
        except json.JSONDecodeError:
            raise HTTPException(status_code=400, detail="Invalid schema JSON")
        schema_system_prompt = None
        if isinstance(schema_data, dict):
            if "fields" in schema_data and isinstance(schema_data["fields"], list):
                schema_system_prompt = schema_data.get("system_prompt")
                schema_data = schema_data["fields"]
            else:
                schema_data = [{"key": k, "prompt": v} for k, v in schema_data.items()]
        if not isinstance(schema_data, list):
            raise HTTPException(status_code=400, detail="Schema must be a list of fields")

        # 3. Get Model Config (use active configuration)
        config = session.exec(
            select(ModelConfig).where(
                ModelConfig.user_id == current_user.id,
                ModelConfig.is_active == True
            )
        ).first()
        if not config:
            dash_key = os.getenv("DASHSCOPE_API_KEY")
            if dash_key:
                config = ModelConfig(
                    user_id=current_user.id,
                    name="Default-Dashscope",
                    api_key=dash_key,
                    model_name="qwen-plus",
                    base_url="https://dashscope.aliyuncs.com/compatible-mode/v1",
                    is_active=True
                )
            else:
                ms_key = os.getenv("MODELSCOPE_API_KEY", "")
                config = ModelConfig(
                    user_id=current_user.id,
                    name="Default-ModelScope",
                    api_key=ms_key or "",
                    model_name="Qwen/Qwen3-VL-235B-A22B-Instruct",
                    base_url="https://api-inference.modelscope.cn/v1/",
                    is_active=True
                )

        print(f"[EXTRACTION] Using config: {config.name}")
        print(f"[EXTRACTION] Model: {config.model_name}")
        print(f"[EXTRACTION] Base URL: {config.base_url}")
        print(f"[EXTRACTION] API Key: {config.api_key[:10]}...")

        def process_file_content(file_path, filename):
            try:
                file_ext = filename.split('.')[-1].lower()
                if file_ext == 'pdf':
                    doc = fitz.open(file_path)
                    preview_dir = os.path.join(os.path.dirname(file_path), f"{file_id}_preview")
                    if not os.path.exists(preview_dir):
                        os.makedirs(preview_dir)
                    pages = []
                    scale = 2
                    need_ocr = []
                    for i in range(len(doc)):
                        page = doc.load_page(i)
                        img_path = os.path.join(preview_dir, f"page_{i}.png")
                        if not os.path.exists(img_path):
                            matrix = fitz.Matrix(scale, scale)
                            pix = page.get_pixmap(matrix=matrix)
                            pix.save(img_path)
                            width, height = pix.width, pix.height
                        else:
                            with Image.open(img_path) as im:
                                width, height = im.size
                        cache_path = os.path.join(preview_dir, f"lines_{i}.json")
                        if os.path.exists(cache_path):
                            with open(cache_path, "r", encoding="utf-8") as cf:
                                lines = json.load(cf)
                            pages.append({"index": i, "image_path": img_path, "width": width, "height": height, "lines": lines})
                            continue
                        lines = []
                        d = page.get_text("dict")
                        has_vector = False
                        for b in d.get("blocks", []):
                            for ln in b.get("lines", []):
                                spans = ln.get("spans", [])
                                if not spans:
                                    continue
                                has_vector = True
                                for sp in spans:
                                    bb = sp.get("bbox", [0, 0, 0, 0])
                                    xmin = float(bb[0] * scale)
                                    ymin = float(bb[1] * scale)
                                    xmax = float(bb[2] * scale)
                                    ymax = float(bb[3] * scale)
                                    text = sp.get("text", "")
                                    if text:
                                        lines.append({"text": text, "bbox": [xmin, ymin, xmax, ymax]})
                        if has_vector:
                            lines.sort(key=lambda x: (x["bbox"][1], x["bbox"][0]))
                            with open(cache_path, "w", encoding="utf-8") as cf:
                                json.dump(lines, cf, ensure_ascii=False)
                            pages.append({"index": i, "image_path": img_path, "width": width, "height": height, "lines": lines})
                        else:
                            need_ocr.append({"index": i, "image_path": img_path, "width": width, "height": height, "cache": cache_path})
                    doc.close()
                    if need_ocr:
                        workers = min(max(1, (os.cpu_count() or 4) // 2), 6)
                        engine = RapidOCR()
                        with ThreadPoolExecutor(max_workers=workers) as ex:
                            futs = {}
                            for item in need_ocr:
                                futs[ex.submit(lambda p: engine(p["image_path"]), item)] = item
                            for fut in as_completed(futs):
                                item = futs[fut]
                                lines = []
                                try:
                                    out = fut.result()
                                    boxes = getattr(out, "boxes", None)
                                    txts = getattr(out, "txts", None)
                                    if boxes is not None and txts is not None:
                                        for j in range(len(txts)):
                                            quad = boxes[j]
                                            xs = [quad[0][0], quad[1][0], quad[2][0], quad[3][0]]
                                            ys = [quad[0][1], quad[1][1], quad[2][1], quad[3][1]]
                                            xmin = float(min(xs))
                                            ymin = float(min(ys))
                                            xmax = float(max(xs))
                                            ymax = float(max(ys))
                                            lines.append({"text": str(txts[j]), "bbox": [xmin, ymin, xmax, ymax]})
                                except Exception as e:
                                    print(f"[OCR] Page {item['index']} OCR failed: {e}")
                                lines.sort(key=lambda x: (x["bbox"][1], x["bbox"][0]))
                                try:
                                    with open(item["cache"], "w", encoding="utf-8") as cf:
                                        json.dump(lines, cf, ensure_ascii=False)
                                except Exception as e:
                                    print(f"[CACHE] Write failed for {item['cache']}: {e}")
                                pages.append({"index": item["index"], "image_path": item["image_path"], "width": item["width"], "height": item["height"], "lines": lines})
                        pages.sort(key=lambda p: p["index"])
                    full_text_parts = []
                    for p in pages:
                        full_text_parts.append("\n".join([ln["text"] for ln in p["lines"]]))
                    full_text = "\n".join(full_text_parts)
                    return {"type": "pdf", "pages": pages, "text": full_text}
                elif file_ext in ['png', 'jpg', 'jpeg', 'bmp', 'webp']:
                    preview_dir = os.path.join(os.path.dirname(file_path), f"{file_id}_preview")
                    if not os.path.exists(preview_dir):
                        os.makedirs(preview_dir)
                    target = os.path.join(preview_dir, "page_0.png")
                    if not os.path.exists(target):
                        with open(file_path, "rb") as rf:
                            with open(target, "wb") as wf:
                                wf.write(rf.read())
                    try:
                        out = RapidOCR()(target)
                    except Exception as e:
                        print(f"[OCR] Image OCR failed: {e}")
                        out = None
                    boxes = getattr(out, "boxes", None)
                    txts = getattr(out, "txts", None)
                    with Image.open(target) as im:
                        width, height = im.size
                    lines = []
                    if boxes is not None and txts is not None:
                        for j in range(len(txts)):
                            quad = boxes[j]
                            xs = [quad[0][0], quad[1][0], quad[2][0], quad[3][0]]
                            ys = [quad[0][1], quad[1][1], quad[2][1], quad[3][1]]
                            xmin = float(min(xs))
                            ymin = float(min(ys))
                            xmax = float(max(xs))
                            ymax = float(max(ys))
                            lines.append({"text": str(txts[j]), "bbox": [xmin, ymin, xmax, ymax]})
                    pages = [{"index": 0, "image_path": target, "width": width, "height": height, "lines": sorted(lines, key=lambda x: (x["bbox"][1], x["bbox"][0]))}]
                    full_text = "\n".join([ln["text"] for ln in pages[0]["lines"]])
                    return {"type": "image", "pages": pages, "text": full_text}
                elif file_ext == 'docx':
                    import docx
                    doc = docx.Document(file_path)
                    full_text = []
                    for para in doc.paragraphs:
                        full_text.append(para.text)
                    return {"type": "docx", "pages": [], "text": "\n".join(full_text)}
                elif file_ext == 'txt':
                    with open(file_path, "r", encoding="utf-8") as f:
                        return {"type": "txt", "pages": [], "text": f.read()}
                else:
                    return {"type": "unknown", "pages": [], "text": ""}
            except Exception as e:
                raise e

        # Use absolute path to avoid issues in threadpool
        abs_file_path = os.path.abspath(file.file_path)
        processed = await run_in_threadpool(process_file_content, abs_file_path, file.filename)

        # CHECK: If file was deleted during processing
        try:
            session.refresh(file)
        except Exception:
            print(f"File {file_id} was deleted (refresh failed), aborting extraction.")
            return
            
        if not file:
             print(f"File {file_id} was deleted, aborting extraction.")
             return

        chunk_size = 5
        schema_chunks = [schema_data[i:i + chunk_size] for i in range(0, len(schema_data), chunk_size)]
        
        client = AsyncOpenAI(
            api_key=config.api_key,
            base_url=config.base_url
        )

        def norm(s: str) -> str:
            t = "".join(str(s).lower().split())
            return re.sub(r"[\s\-，。；：、！!？?\"'（）()《》<>【】]+", "", t)

        def build_anchors(key: str, prompt: str) -> List[str]:
            parts: List[str] = []
            if prompt:
                parts += re.split(r"[^\w\u4e00-\u9fa5]+", prompt)
            if key:
                parts += re.split(r"[^\w\u4e00-\u9fa5]+", key)
            return [x.lower() for x in parts if x and len(x) >= 2]

        def build_regexes(key: str, prompt: str) -> List[re.Pattern]:
            pats = []
            lk = (key or "").lower()
            lp = (prompt or "").lower()
            if any(w in lk or w in lp for w in ["date", "日期"]):
                pats.append(re.compile(r"\d{4}[-/.年]?\d{1,2}[-/.月]?\d{1,2}(日)?"))
            if any(w in lk or w in lp for w in ["amount", "total", "金额", "价", "合计", "premium", "保费", "保险费"]):
                pats.append(re.compile(r"(?:¥|人民币)?\s?\d+(?:,\d{3})*(?:\.\d{1,2})?\s*元?"))
            if any(w in lk or w in lp for w in ["时效", "期限", "宽限期", "天", "日"]):
                pats.append(re.compile(r"\b\d+\s*(?:天|日|工作日)\b"))
            if any(w in lk or w in lp for w in ["company", "公司", "company_name"]):
                pats.append(re.compile(r"[\u4e00-\u9fa5A-Za-z（）()]{2,}(?:保险)?[\u4e00-\u9fa5A-Za-z（）()]*公司"))
                pats.append(re.compile(r"[A-Za-z&\s]{2,}(?:Insurance\s+)?(?:Co\.,?\s*Ltd\.?|Company)", re.IGNORECASE))
            if any(w in lk or w in lp for w in ["invoice", "发票", "票号", "号码"]):
                pats.append(re.compile(r"[A-Za-z0-9\-]{6,}"))
            return pats

        async def process_chunk(chunk):
            async with _get_user_sem(current_user.id):
                system_prompt = schema_system_prompt or (
                    "You are a document extraction expert. "
                    "Only return a valid JSON object (no extra text). "
                    "For each field, return an object with keys: value, source_text. "
                    "If the information does not exist, return empty string for both value and source_text. "
                    "source_text must be the exact contiguous snippet from the document (prefer one sentence), length 40-160 chars."
                )
                
                user_content = []
                keys = [str(it.get("key")) for it in chunk if it.get("key")]
                user_content.append({"type": "text", "text": "请仅返回JSON对象。对象必须使用列表中的字段名作为键；每个键对应一个仅包含'value'与'source_text'属性的对象。若不存在请都返回空字符串。"})
                user_content.append({"type": "text", "text": f"Field names: {', '.join(keys)}"})
                doc_text = processed.get("text") or ""
                if len(doc_text) > 25000:
                    doc_text = doc_text[:25000]
                if doc_text:
                    user_content.append({"type": "text", "text": f"Document Content:\n{doc_text}\n"})
                for item in chunk:
                    key = item.get("key")
                    desc = item.get("prompt")
                    user_content.append({"type": "text", "text": f"- {key}: {desc}\n"})

                messages = [
                    {'role': 'system', 'content': system_prompt},
                    {'role': 'user', 'content': user_content}
                ]

                # Retry logic with exponential backoff
                max_retries = 3
                for attempt in range(max_retries):
                    try:
                        print(f"[EXTRACTION] API call attempt {attempt + 1}/{max_retries}")
                        response = await client.chat.completions.create(
                            model=config.model_name,
                            messages=messages,
                            temperature=0,
                            stream=False,
                            timeout=120,
                            response_format={"type": "json_object"}
                        )
                        print(f"[EXTRACTION] API call successful")
                        break # Success, exit loop
                    except Exception as e:
                        print(f"[EXTRACTION] API call failed on attempt {attempt + 1}: {type(e).__name__}: {str(e)}")
                        if attempt == max_retries - 1:
                            print(f"API call failed after {max_retries} attempts: {e}")
                            raise e # Re-raise last exception
                        
                        wait_time = 2 ** attempt # 1s, 2s, 4s
                        print(f"API call failed (attempt {attempt+1}/{max_retries}), retrying in {wait_time}s... Error: {e}")
                        await asyncio.sleep(wait_time)
                
                content = response.choices[0].message.content
                content = content.replace("```json", "").replace("```", "").strip()

                def force_schema_json(field_names: List[str], raw: str):
                    try:
                        parsed = json.loads(raw)
                    except Exception:
                        m = re.search(r"\{[\s\S]*\}", raw)
                        if m:
                            try:
                                parsed = json.loads(m.group(0))
                            except Exception:
                                parsed = None
                        else:
                            parsed = None
                    out = {}
                    if isinstance(parsed, dict):
                        for name in field_names:
                            v = parsed.get(name)
                            val = None
                            src = ""
                            if isinstance(v, dict):
                                val = v.get("value")
                                src = v.get("source_text") or ""
                            else:
                                val = v
                            out[name] = {"value": val, "source_text": src}
                        return out
                    for name in field_names:
                        val = None
                        src = ""
                        try:
                            name_esc = re.escape(name)
                            pattern = (
                                '"' + name_esc + '"' +
                                r"\s*:\s*(\"[^\"]*\"|\{[\s\S]*?\}|\[[\s\S]*?\]|null|[0-9.]+)"
                            )
                            rg = re.compile(pattern, re.IGNORECASE)
                            mm = rg.search(raw)
                            if mm:
                                grp = mm.group(1)
                                if grp.startswith('"') and grp.endswith('"'):
                                    val = grp[1:-1]
                                elif grp.lower() == 'null':
                                    val = None
                                else:
                                    try:
                                        val_parsed = json.loads(grp)
                                        if isinstance(val_parsed, dict):
                                            val = val_parsed.get('value')
                                            src = val_parsed.get('source_text') or ""
                                        elif isinstance(val_parsed, (str, int, float)):
                                            val = val_parsed
                                    except Exception:
                                        val = grp
                        except Exception:
                            pass
                        out[name] = {"value": val, "source_text": src}
                    return out

                return force_schema_json(keys, content)

        # Run chunks in parallel
        results = await asyncio.gather(*[process_chunk(chunk) for chunk in schema_chunks])
        
        # Merge results
        def sanitize_value(val: Optional[str]) -> Optional[str]:
            if val is None:
                return None
            s = str(val).strip()
            if s == "":
                return None
            low = s.lower()
            if low in {"未提及", "未找到", "未定义", "不适用", "n/a", "na", "none", "null", "无"}:
                return None
            if re.search(r"未[\w\u4e00-\u9fa5]*提及|未[\w\u4e00-\u9fa5]*找到", s):
                return None
            return s

        extracted_raw = {}
        for res in results:
            extracted_raw.update(res)
        final = {}
        pages = processed.get("pages", [])
        doc_text_full = str(processed.get("text") or "")
        prompt_map = {}
        try:
            for item in schema_data:
                prompt_map[item.get("key")] = item.get("prompt")
        except Exception:
            pass
        for k, v in extracted_raw.items():
            val_obj = v if isinstance(v, dict) else {"value": v}
            val = sanitize_value(val_obj.get("value"))
            src_text = str(val_obj.get("source_text") or "").strip()
            hit = None
            present = False
            best = None
            regs = build_regexes(k, prompt_map.get(k))
            anchors = build_anchors(k, prompt_map.get(k))
            lk = (k or "").lower()
            lp = (prompt_map.get(k) or "").lower()
            is_amount = any(w in lk or w in lp for w in ["premium", "保费", "保险费", "金额"])

            # 1) Try direct match using source_text
            ns = norm(src_text) if src_text else None
            if ns:
                for p in pages:
                    w = p.get("width") or 1
                    h = p.get("height") or 1
                    lines = p.get("lines", [])
                    for start in range(len(lines)):
                        for end in range(start, min(len(lines), start + 12)):
                            concat = "".join(norm(lines[i].get("text", "")) for i in range(start, end + 1))
                            ratio = 0.0
                            try:
                                ratio = difflib.SequenceMatcher(None, concat, ns).ratio()
                            except Exception:
                                ratio = 0.0
                            if (ns in concat) or (len(ns) >= 20 and ratio >= 0.92):
                                segs = [norm(lines[i].get("text", "")) for i in range(start, end + 1)]
                                if ns in concat:
                                    pos = concat.find(ns)
                                    endpos = pos + len(ns)
                                    acc = 0
                                    sidx = start
                                    eidx = start
                                    for j, sg in enumerate(segs):
                                        if acc + len(sg) > pos and sidx == start:
                                            sidx = start + j
                                        if acc + len(sg) >= endpos:
                                            eidx = start + j
                                            break
                                        acc += len(sg)
                                else:
                                    sidx, eidx = start, end
                                xs = [lines[i].get("bbox", [0,0,0,0])[0] for i in range(sidx, eidx + 1)]
                                ys = [lines[i].get("bbox", [0,0,0,0])[1] for i in range(sidx, eidx + 1)]
                                xes = [lines[i].get("bbox", [0,0,0,0])[2] for i in range(sidx, eidx + 1)]
                                yes = [lines[i].get("bbox", [0,0,0,0])[3] for i in range(sidx, eidx + 1)]
                                xmin = float(min(xs)); ymin = float(min(ys)); xmax = float(max(xes)); ymax = float(max(yes))
                                box_2d = [int(1000 * xmin / w), int(1000 * ymin / h), int(1000 * xmax / w), int(1000 * ymax / h)]
                                snippet = " ".join(lines[i].get("text", "").strip() for i in range(sidx, eidx + 1))
                                best = {"value": val if val is not None else snippet, "source_text": src_text or snippet, "box_2d": box_2d, "page_num": p.get("index", 0)}
                                present = True
                                break
                        if present:
                            break
                    if present:
                        break

            # 2) Fallback to value-driven matching (with anchors)
            if not present:
                nv = norm(val) if isinstance(val, str) and val else None
                for p in pages:
                    w = p.get("width") or 1
                    h = p.get("height") or 1
                    for ln in p.get("lines", []):
                        txt = ln.get("text", "")
                        nline = norm(txt)
                        reg_hit = regs and any(rg.search(txt) for rg in regs)
                        anchor_hit = anchors and any(a and a in nline for a in anchors)
                        cond_nv = nv and nv in nline
                        cond_rg = reg_hit and anchor_hit
                        if cond_nv or cond_rg:
                            bb = ln.get("bbox", [0, 0, 0, 0])
                            box_2d = [int(1000 * bb[0] / w), int(1000 * bb[1] / h), int(1000 * bb[2] / w), int(1000 * bb[3] / h)]
                            snippet = txt.strip()
                            best = {"value": val if val is not None else snippet, "source_text": src_text or snippet, "box_2d": box_2d, "page_num": p.get("index", 0)}
                            present = True
                            break
                    if present:
                        break
                if not present:
                    for p in pages:
                        w = p.get("width") or 1
                        h = p.get("height") or 1
                        lines = p.get("lines", [])
                        for start in range(len(lines)):
                            begin = start
                            for end in range(start, min(len(lines), start + 12)):
                                concat = "".join(norm(lines[i].get("text", "")) for i in range(begin, end + 1))
                                ratio = 0.0
                                if nv:
                                    try:
                                        ratio = difflib.SequenceMatcher(None, concat, nv).ratio()
                                    except Exception:
                                        ratio = 0.0
                                reg_window = bool(regs) and any(
                                    rg.search(lines[i].get("text", ""))
                                    for rg in regs
                                    for i in range(begin, end + 1)
                                )
                                anchor_near = anchors and any((a and a in concat) for a in anchors)
                                cond_nv2 = (nv and nv in concat) or (nv and len(nv) >= 10 and ratio >= 0.88)
                                cond_rg2 = reg_window and anchor_near
                                if cond_nv2 or cond_rg2:
                                    sidx, eidx = begin, end
                                    if nv and nv in concat:
                                        pos = concat.find(nv)
                                        endpos = pos + len(nv)
                                        acc = 0
                                        for j in range(begin, end + 1):
                                            sg = norm(lines[j].get("text", ""))
                                            if acc + len(sg) > pos and sidx == begin:
                                                sidx = j
                                            if acc + len(sg) >= endpos:
                                                eidx = j
                                                break
                                            acc += len(sg)
                                    xs = [lines[i].get("bbox", [0,0,0,0])[0] for i in range(sidx, eidx + 1)]
                                    ys = [lines[i].get("bbox", [0,0,0,0])[1] for i in range(sidx, eidx + 1)]
                                    xes = [lines[i].get("bbox", [0,0,0,0])[2] for i in range(sidx, eidx + 1)]
                                    yes = [lines[i].get("bbox", [0,0,0,0])[3] for i in range(sidx, eidx + 1)]
                                    xmin = float(min(xs)); ymin = float(min(ys)); xmax = float(max(xes)); ymax = float(max(yes))
                                    box_2d = [int(1000 * xmin / w), int(1000 * ymin / h), int(1000 * xmax / w), int(1000 * ymax / h)]
                                    snippet = " ".join(lines[i].get("text", "").strip() for i in range(sidx, eidx + 1))
                                    best = {"value": val if val is not None else snippet, "source_text": src_text or snippet, "box_2d": box_2d, "page_num": p.get("index", 0)}
                                    present = True
                                    break
                            if present:
                                break
                        if present:
                            break
            if not present and not pages and doc_text_full:
                nfull = norm(doc_text_full)
                if (nv and nv in nfull) or (regs and any(rg.search(doc_text_full) for rg in regs)):
                    present = True
                    best = {"value": val, "source_text": src_text or None, "box_2d": None, "page_num": None}
            if present and best:
                hit = best
            else:
                if (k or "").lower() in {"company_name", "company", "公司名称"} and pages:
                    for p in pages:
                        for ln in p.get("lines", []):
                            t = ln.get("text", "")
                            if re.search(r"[\u4e00-\u9fa5A-Za-z（）()]{2,}(?:保险)?[\u4e00-\u9fa5A-Za-z（）()]*公司", t) or re.search(r"[A-Za-z&\s]{2,}(?:Insurance\s+)?(?:Co\.,?\s*Ltd\.?|Company)", t, re.IGNORECASE):
                                bb = ln.get("bbox", [0,0,0,0])
                                w = p.get("width") or 1
                                h = p.get("height") or 1
                                box_2d = [int(1000 * bb[0] / w), int(1000 * bb[1] / h), int(1000 * bb[2] / w), int(1000 * bb[3] / h)]
                                cand = t.strip()
                                hit = {"value": cand, "source_text": src_text or cand, "box_2d": box_2d, "page_num": p.get("index", 0)}
                                break
                        if hit:
                            break
                if not hit:
                    hit = {"value": None, "source_text": None, "box_2d": None, "page_num": None}
            final[k] = hit
        result_json = json.dumps(final)

        # 7. Save Result
        # Check if file still exists before saving
        try:
            session.refresh(file)
        except Exception:
            print(f"File {file_id} was deleted during extraction, cannot save result.")
            return

        # CRITICAL FIX: Delete any existing results again to prevent race conditions
        # where multiple extractions ran in parallel. We only want the latest one.
        existing_results = session.exec(select(ExtractionResult).where(ExtractionResult.file_id == file_id)).all()
        for res in existing_results:
            session.delete(res)
            
        extraction_result = ExtractionResult(
            file_id=file_id,
            schema_id=schema_id,
            result_data=result_json
        )
        session.add(extraction_result)
        
        file.status = "completed"
        session.add(file)
        
        session.commit()
        session.refresh(extraction_result)

        return extraction_result

    except Exception as e:
        print(f"Extraction error: {e}")
        # Only try to update status if file still exists
        try:
            session.refresh(file)
            file.status = "failed"
            session.add(file)
            session.commit()
        except Exception:
            print(f"Could not update status for file {file_id} (file might be deleted)")
            
        raise HTTPException(status_code=500, detail=f"Extraction error: {str(e)}")

@router.get("/results/{file_id}", response_model=List[ExtractionResult])
def get_results(
    file_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    file = session.get(File, file_id)
    if not file or file.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail="File not found")
    return session.exec(select(ExtractionResult).where(ExtractionResult.file_id == file_id)).all()



@router.get("/export_all")
def export_all_results(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    # Fetch all files for user
    files = session.exec(select(File).where(File.owner_id == current_user.id)).all()
    
    import csv
    import io
    from fastapi.responses import StreamingResponse
    
    # 1. Gather all data and keys
    all_data = []
    all_keys = set()
    
    def get_val(obj):
        if isinstance(obj, dict):
            return obj.get('value')
        return obj

    for file in files:
        result = session.exec(select(ExtractionResult).where(ExtractionResult.file_id == file.id)).first()
        if not result:
            continue
            
        try:
            original = json.loads(result.result_data)
            corrected = json.loads(result.corrected_data) if result.corrected_data else None
            
            # Collect keys
            current_keys = set(original.keys())
            if corrected:
                current_keys.update(corrected.keys())
            all_keys.update(current_keys)
            
            all_data.append({
                'file': file,
                'original': original,
                'corrected': corrected
            })
            
        except Exception as e:
            print(f"Error processing file {file.id} for export: {e}")

    # 2. Sort keys for consistent column order
    sorted_keys = sorted(list(all_keys))
    
    output = io.StringIO()
    writer = csv.writer(output)
    
    # 3. Header
    header = ['FileName', 'UserName', 'Status', 'ValueType'] + sorted_keys
    writer.writerow(header)
    
    # 4. Write Data
    for item in all_data:
        file = item['file']
        original = item['original']
        corrected = item['corrected']
        
        # Row 1: Original Values
        row_original = [file.filename, current_user.username, file.status, 'OriginalValue']
        for key in sorted_keys:
            val = get_val(original.get(key))
            row_original.append(val)
        writer.writerow(row_original)
        
        # Row 2: Corrected (Final) Values
        row_corrected = [file.filename, current_user.username, file.status, 'CorrectedValue']
        for key in sorted_keys:
            orig_val = get_val(original.get(key))
            corr_val_obj = corrected.get(key) if corrected else None
            corr_val = get_val(corr_val_obj)
            
            # Effective value: Corrected if exists, else Original
            final_val = corr_val if corr_val is not None else orig_val
            row_corrected.append(final_val)
        writer.writerow(row_corrected)

    output.seek(0)
    # Add BOM for Excel compatibility with UTF-8
    return StreamingResponse(
        iter([output.getvalue().encode('utf-8-sig')]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=all_extraction_results_wide.csv"}
    )

@router.get("/export/{file_id}")
def export_results(
    file_id: int,
    format: str = "excel",
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    file = session.get(File, file_id)
    if not file or file.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail="File not found")
    
    results = session.exec(select(ExtractionResult).where(ExtractionResult.file_id == file_id)).all()
    
    if not results:
        raise HTTPException(status_code=404, detail="No results to export")
        
    import pandas as pd
    from io import BytesIO
    from fastapi.responses import StreamingResponse
    
    data = []
    for r in results:
        item = json.loads(r.result_data)
        item['created_at'] = r.created_at
        data.append(item)
        
    df = pd.DataFrame(data)
    
    if format == "excel":
        output = BytesIO()
        with pd.ExcelWriter(output, engine='openpyxl') as writer:
            df.to_excel(writer, index=False)
        output.seek(0)
        
        headers = {
            'Content-Disposition': f'attachment; filename="{file.filename}_results.xlsx"'
        }
        return StreamingResponse(output, headers=headers, media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    
    raise HTTPException(status_code=400, detail="Unsupported format")

from pydantic import BaseModel

class ExtractionUpdate(BaseModel):
    corrected_data: str

@router.put("/results/{result_id}")
def update_result(
    result_id: int,
    update_data: ExtractionUpdate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    result = session.get(ExtractionResult, result_id)
    if not result:
        raise HTTPException(status_code=404, detail="Result not found")
    
    # Verify ownership via file
    file = session.get(File, result.file_id)
    if not file or file.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized")
        
    result.corrected_data = update_data.corrected_data
    session.add(result)
    session.commit()
    session.refresh(result)
    return result
