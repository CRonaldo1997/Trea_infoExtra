import React, { useCallback, useRef } from 'react';
import { Box, Typography, Button } from '@mui/material';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';

const FileUploader = ({ onUpload }) => {
    const fileInputRef = useRef(null);
    const folderInputRef = useRef(null);

    React.useEffect(() => {
        if (folderInputRef.current) {
            folderInputRef.current.setAttribute("webkitdirectory", "");
            folderInputRef.current.setAttribute("directory", "");
            folderInputRef.current.setAttribute("multiple", "");
        }
    }, []);

    const handleDrop = useCallback((e) => {
        e.preventDefault();
        const files = Array.from(e.dataTransfer.files);
        if (files.length > 0) {
            onUpload(files);
        }
    }, [onUpload]);

    const handleDragOver = (e) => {
        e.preventDefault();
    };

    const handleFileSelect = (e) => {
        const inputType = e.target === folderInputRef.current ? 'folder' : 'file';
        console.log(`[FileUploader] ${inputType} input changed`);
        const files = Array.from(e.target.files);
        console.log(`[FileUploader] Selected ${files.length} files from ${inputType}:`, files.map(f => f.name));
        if (files.length > 0) {
            onUpload(files);
        } else {
            console.warn("[FileUploader] No files selected");
        }
        // Reset value to allow selecting same files again
        e.target.value = null;
    };

    return (
        <Box
            sx={{
                p: 6,
                border: '1px dashed #e0e0e0',
                borderRadius: 4,
                textAlign: 'center',
                bgcolor: '#fafafa',
                cursor: 'pointer',
                transition: 'all 0.2s',
                '&:hover': {
                    borderColor: '#1976d2',
                    bgcolor: '#f0f7ff'
                }
            }}
            onDrop={handleDrop}
            onDragOver={handleDragOver}
        >
            <input
                type="file"
                ref={fileInputRef}
                multiple
                style={{ display: 'none' }}
                onChange={handleFileSelect}
            />
            <input
                type="file"
                ref={folderInputRef}
                multiple
                {...{ webkitdirectory: "", directory: "" }}
                style={{ display: 'none' }}
                onChange={handleFileSelect}
            />

            <Box sx={{
                width: 64, height: 64, borderRadius: '50%', bgcolor: 'white',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                mx: 'auto', mb: 2, boxShadow: '0 2px 10px rgba(0,0,0,0.05)'
            }}>
                <CloudUploadIcon sx={{ fontSize: 32, color: '#1976d2' }} />
            </Box>

            <Typography variant="h6" gutterBottom>
                拖放文档到此处
            </Typography>
            <Typography variant="body2" color="textSecondary" sx={{ mb: 3 }}>
                支持 PDF, 图片, 文本, Word
            </Typography>

            <Box sx={{ display: 'flex', gap: 2, justifyContent: 'center' }}>
                <Button
                    variant="contained"
                    onClick={() => fileInputRef.current.click()}
                    sx={{ borderRadius: 5, px: 3, textTransform: 'none' }}
                >
                    选择文件
                </Button>
                <Button
                    variant="outlined"
                    startIcon={<FolderOpenIcon />}
                    sx={{ borderRadius: 5, px: 3, textTransform: 'none', bgcolor: 'white' }}
                    onClick={() => folderInputRef.current.click()}
                >
                    选择文件夹
                </Button>
            </Box>
        </Box>
    );
};

export default FileUploader;
