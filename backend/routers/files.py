import os
import shutil
from typing import List
from fastapi import APIRouter, Depends, UploadFile, File as FastAPIFile, HTTPException
from sqlmodel import Session, select
from database import get_session
from models import User, File
from routers.auth import get_current_user

router = APIRouter(prefix="/files", tags=["files"])

STORAGE_DIR = "../storage"

@router.post("/upload", response_model=File)
async def upload_file(
    file: UploadFile = FastAPIFile(...),
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    try:
        print(f"[FILES] Uploading file: {file.filename} for user {current_user.id}")
        print(f"[FILES] Content type: {file.content_type}")
        
        # Extract just the filename, removing any directory path
        # (browsers include folder path when uploading folders)
        original_filename = file.filename
        clean_filename = os.path.basename(file.filename.replace('\\', '/'))
        print(f"[FILES] Original filename: {original_filename}")
        print(f"[FILES] Clean filename: {clean_filename}")
        
        user_storage = os.path.join(STORAGE_DIR, str(current_user.id))
        print(f"[FILES] Creating storage directory: {user_storage}")
        os.makedirs(user_storage, exist_ok=True)
        
        file_path = os.path.join(user_storage, clean_filename)
        print(f"[FILES] Target file path: {file_path}")
        
        # Handle duplicate filenames
        if os.path.exists(file_path):
            print(f"[FILES] File already exists, finding unique name")
            base, ext = os.path.splitext(clean_filename)
            import time
            timestamp = int(time.time())
            clean_filename = f"{base}_{timestamp}{ext}"
            file_path = os.path.join(user_storage, clean_filename)
            print(f"[FILES] Using unique filename: {clean_filename}")

        print(f"[FILES] Writing file to disk...")
        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
        print(f"[FILES] File written successfully")
            
        print(f"[FILES] Creating database record...")
        db_file = File(filename=clean_filename, file_path=file_path, owner_id=current_user.id)
        session.add(db_file)
        session.commit()
        session.refresh(db_file)
        print(f"[FILES] File uploaded successfully: {db_file.id} - {db_file.filename}")
        return db_file
    except Exception as e:
        print(f"[FILES] ERROR during upload: {type(e).__name__}: {str(e)}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Upload failed: {str(e)}")

@router.get("/", response_model=List[File])
def list_files(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    print(f"[FILES] Requesting files for user: {current_user.username} (ID: {current_user.id})")
    files = session.exec(select(File).where(File.owner_id == current_user.id)).all()
    print(f"[FILES] Found {len(files)} files for user {current_user.id}. File IDs: {[f.id for f in files]}")
    return files

from pydantic import BaseModel

class FileUpdate(BaseModel):
    status: str

@router.put("/{file_id}", response_model=File)
def update_file(
    file_id: int,
    update_data: FileUpdate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    file = session.get(File, file_id)
    if not file or file.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail="File not found")
    
    if update_data.status:
        file.status = update_data.status
        
    session.add(file)
    session.commit()
    session.refresh(file)
    return file

@router.delete("/{file_id}")
def delete_file(
    file_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    print(f"[FILES] Deleting file {file_id} for user {current_user.id}")
    file = session.get(File, file_id)
    if not file or file.owner_id != current_user.id:
        print(f"[FILES] File {file_id} not found or unauthorized")
        raise HTTPException(status_code=404, detail="File not found")
        
    if os.path.exists(file.file_path):
        try:
            os.remove(file.file_path)
            print(f"[FILES] Deleted file from disk: {file.file_path}")
        except Exception as e:
            print(f"[FILES] Error deleting file from disk: {e}")
            
    # Delete extraction results first (foreign key constraint)
    from models import ExtractionResult
    results = session.exec(select(ExtractionResult).where(ExtractionResult.file_id == file.id)).all()
    for result in results:
        session.delete(result)

    # Also remove preview dir
    preview_dir = os.path.join(os.path.dirname(file.file_path), f"{file.id}_preview")
    if os.path.exists(preview_dir):
        try:
            shutil.rmtree(preview_dir)
            print(f"[FILES] Deleted preview dir: {preview_dir}")
        except Exception as e:
            print(f"[FILES] Error deleting preview dir: {e}")
        
    session.delete(file)
    session.commit()
    print(f"[FILES] File {file_id} deleted from database")
    return {"ok": True}

@router.delete("/")
def delete_all_files(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    print(f"[FILES] Deleting all files for user {current_user.id}")
    files = session.exec(select(File).where(File.owner_id == current_user.id)).all()
    print(f"[FILES] Found {len(files)} files to delete")
    
    for file in files:
        # Delete extraction results first (foreign key constraint)
        from models import ExtractionResult
        results = session.exec(select(ExtractionResult).where(ExtractionResult.file_id == file.id)).all()
        for result in results:
            session.delete(result)
        
        # Delete file from disk
        if os.path.exists(file.file_path):
            try:
                os.remove(file.file_path)
                print(f"[FILES] Deleted file from disk: {file.file_path}")
            except Exception as e:
                print(f"[FILES] Error deleting file: {e}")
                
        # Also remove preview dir
        preview_dir = os.path.join(os.path.dirname(file.file_path), f"{file.id}_preview")
        if os.path.exists(preview_dir):
            try:
                shutil.rmtree(preview_dir)
                print(f"[FILES] Deleted preview dir: {preview_dir}")
            except Exception as e:
                print(f"[FILES] Error deleting preview dir: {e}")
                
        session.delete(file)
    
    session.commit()
    print(f"[FILES] All files deleted for user {current_user.id}")
    return {"ok": True, "deleted": len(files)}

@router.get("/{file_id}/preview")
def get_file_preview(
    file_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    file = session.get(File, file_id)
    if not file or file.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail="File not found")
    
    # Create preview directory
    preview_dir = os.path.join(os.path.dirname(file.file_path), f"{file_id}_preview")
    if not os.path.exists(preview_dir):
        os.makedirs(preview_dir)
        
        file_ext = file.filename.split('.')[-1].lower()
        if file_ext == 'pdf':
            import fitz
            doc = fitz.open(file.file_path)
            for i, page in enumerate(doc):
                # Use 2x zoom for better quality previews
                matrix = fitz.Matrix(2, 2)
                pix = page.get_pixmap(matrix=matrix)
                pix.save(os.path.join(preview_dir, f"page_{i}.png"))
        elif file_ext in ['png', 'jpg', 'jpeg', 'bmp', 'webp']:
            import shutil
            shutil.copy(file.file_path, os.path.join(preview_dir, "page_0.png"))
        elif file_ext == 'docx':
            import docx
            from docx.oxml.text.paragraph import CT_P
            from docx.oxml.table import CT_Tbl
            
            try:
                doc = docx.Document(file.file_path)
                html = ["<html><head><style>"]
                html.append("html, body { height: 100%; margin: 0; box-sizing: border-box; }")
                html.append("body { font-family: Arial, sans-serif; padding: 24px; line-height: 1.6; background: #fff; overflow-y: auto; }")
                html.append(".docx-content { width: 100%; max-width: 100%; margin: 0; }")
                html.append("table { border-collapse: collapse; width: 100%; margin: 10px 0; }")
                html.append("td, th { border: 1px solid #ddd; padding: 8px; }")
                html.append("p { margin: 5px 0; }")
                html.append(".highlight { background-color: yellow; transition: background-color 0.3s; }")
                html.append("</style></head><body><div class=\"docx-content\">")
                
                def process_para(para):
                    p_html = "<p>"
                    for run in para.runs:
                        text = run.text
                        # Simple HTML escaping
                        text = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                        if run.bold: text = f"<b>{text}</b>"
                        if run.italic: text = f"<i>{text}</i>"
                        p_html += text
                    p_html += "</p>"
                    return p_html

                for child in doc.element.body:
                    if isinstance(child, CT_P):
                        para = docx.text.paragraph.Paragraph(child, doc)
                        html.append(process_para(para))
                    elif isinstance(child, CT_Tbl):
                        table = docx.table.Table(child, doc)
                        html.append("<table>")
                        for row in table.rows:
                            html.append("<tr>")
                            for cell in row.cells:
                                html.append("<td>")
                                for para in cell.paragraphs:
                                    html.append(process_para(para))
                                html.append("</td>")
                            html.append("</tr>")
                        html.append("</table>")
                
                html.append("""
                <script>
                    var originalHTML = document.body.innerHTML;
                    function norm(s){ return (s||'').toLowerCase().replace(/\s+/g,'').replace(/[\p{P}\p{S}]/gu,''); }
                    window.addEventListener('message', function(event){
                        if(event.data.type==='highlight'){
                            var text = String(event.data.text||'').trim();
                            document.body.innerHTML = originalHTML;
                            if(!text) return;
                            var target = norm(text);
                            var nodes = Array.from(document.querySelectorAll('p, td, th, li, h1, h2, h3, h4, h5, h6'));
                            var first = null;
                            nodes.forEach(function(el){
                                var t = norm(el.innerText||'');
                                if(t && target && t.indexOf(target)!==-1){
                                    el.classList.add('highlight');
                                    if(!first) first = el;
                                }
                            });
                            if(first){ setTimeout(function(){ first.scrollIntoView({behavior:'smooth', block:'center'}); }, 100); }
                        }
                    });
                </script>
                """)
                html.append("</div></body></html>")
                
                with open(os.path.join(preview_dir, "preview.html"), "w", encoding="utf-8") as f:
                    f.write("".join(html))
            except Exception as e:
                print(f"Error generating DOCX preview: {e}")
                import traceback
                traceback.print_exc()
        else:
            # For non-visual files, maybe just return empty or placeholder?
            # For now, just return empty list
            return []

    # Ensure DOCX preview HTML reflects latest styles
    try:
        file_ext_now = file.filename.split('.')[-1].lower()
        if file_ext_now == 'docx':
            import docx
            from docx.oxml.text.paragraph import CT_P
            from docx.oxml.table import CT_Tbl
            doc = docx.Document(file.file_path)
            html = ["<html><head><style>"]
            html.append("html, body { height: 100%; margin: 0; box-sizing: border-box; }")
            html.append("body { font-family: Arial, sans-serif; padding: 24px; line-height: 1.6; background: #fff; }")
            html.append(".docx-content { width: 100%; max-width: 100%; margin: 0; }")
            html.append("table { border-collapse: collapse; width: 100%; margin: 10px 0; }")
            html.append("td, th { border: 1px solid #ddd; padding: 8px; }")
            html.append("p { margin: 5px 0; }")
            html.append(".highlight { background-color: yellow; transition: background-color 0.3s; }")
            html.append("</style></head><body><div class=\"docx-content\">")
            def process_para2(para):
                p_html = "<p>"
                for run in para.runs:
                    text = run.text
                    text = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                    if run.bold: text = f"<b>{text}</b>"
                    if run.italic: text = f"<i>{text}</i>"
                    p_html += text
                p_html += "</p>"
                return p_html
            for child in doc.element.body:
                if isinstance(child, CT_P):
                    para = docx.text.paragraph.Paragraph(child, doc)
                    html.append(process_para2(para))
                elif isinstance(child, CT_Tbl):
                    table = docx.table.Table(child, doc)
                    html.append("<table>")
                    for row in table.rows:
                        html.append("<tr>")
                        for cell in row.cells:
                            html.append("<td>")
                            for para in cell.paragraphs:
                                html.append(process_para2(para))
                            html.append("</td>")
                        html.append("</tr>")
                    html.append("</table>")
            html.append("""
            <script>
                var originalHTML = document.body.innerHTML;
                function norm(s){ return (s||'').toLowerCase().replace(/\s+/g,'').replace(/[\p{P}\p{S}]/gu,''); }
                window.addEventListener('message', function(event){
                    if(event.data.type==='highlight'){
                        var text = String(event.data.text||'').trim();
                        document.body.innerHTML = originalHTML;
                        if(!text) return;
                        var target = norm(text);
                        var nodes = Array.from(document.querySelectorAll('p, td, th, li, h1, h2, h3, h4, h5, h6'));
                        var first = null;
                        nodes.forEach(function(el){
                            var t = norm(el.innerText||'');
                            if(t && target && t.indexOf(target)!==-1){
                                el.classList.add('highlight');
                                if(!first) first = el;
                            }
                        });
                        if(first){ setTimeout(function(){ first.scrollIntoView({behavior:'smooth', block:'center'}); }, 100); }
                    }
                });
            </script>
            """)
            html.append("</div></body></html>")
            with open(os.path.join(preview_dir, "preview.html"), "w", encoding="utf-8") as f:
                f.write("".join(html))
    except Exception:
        pass

    all_files = [f for f in os.listdir(preview_dir) if (f.endswith('.png') or f == 'preview.html')]
    
    def sort_key(filename):
        if filename == 'preview.html':
            return -1
        if filename.startswith('page_') and filename.endswith('.png'):
            try:
                return int(filename.split('_')[1].split('.')[0])
            except:
                return 999
        return 999

    files = sorted(all_files, key=sort_key)
    
    # Construct URLs
    # Assuming we mount storage at /storage
    # The path relative to storage dir is {user_id}/{file_id}_preview/{filename}
    base_url = f"http://localhost:9000/storage/{current_user.id}/{file_id}_preview"
    return [f"{base_url}/{f}" for f in files]
