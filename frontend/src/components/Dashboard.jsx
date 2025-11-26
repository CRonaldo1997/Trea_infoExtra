import React, { useState, useEffect } from 'react';
import { Box, Typography, Paper, Button, Dialog, DialogContent, IconButton, Chip } from '@mui/material';
import SettingsIcon from '@mui/icons-material/Settings';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import CloseIcon from '@mui/icons-material/Close';
import SchemaBuilder from './SchemaBuilder';
import FileUploader from './FileUploader';
import api from '../api/axios';
import { useNavigate, useOutletContext } from 'react-router-dom';

const Dashboard = () => {
    const [schemas, setSchemas] = useState([]);
    const [selectedSchema, setSelectedSchema] = useState(null);
    const [openSchemaDialog, setOpenSchemaDialog] = useState(false);
    const navigate = useNavigate();
    const { refreshFiles } = useOutletContext() || {}; // Handle case where context might be missing

    useEffect(() => {
        fetchSchemas(false);
    }, []);

    const fetchSchemas = async (preserveSelection = true) => {
        try {
            const res = await api.get('/schemas/');
            setSchemas(res.data);
            if (!preserveSelection && res.data.length > 0) {
                setSelectedSchema(res.data[0]); // Default to first only on initial load
            }
        } catch (err) {
            console.error(err);
        }
    };

    const handleSaveSchema = async (schemaData, shouldCreate = true) => {
        if (!shouldCreate && schemaData.id) {
            setSelectedSchema(schemaData);
            try { sessionStorage.setItem('activeSchemaId', String(schemaData.id)); } catch {}
            setOpenSchemaDialog(false);
            return;
        }

        try {
            const res = await api.post('/schemas/', schemaData);
            await fetchSchemas(true);
            setSelectedSchema(res.data);
            try { sessionStorage.setItem('activeSchemaId', String(res.data.id)); } catch {}
            setOpenSchemaDialog(false);
        } catch (err) {
            console.error(err);
        }
    };

    const handleUpload = async (filesToUpload) => {
        console.log("[Dashboard] Starting upload for", filesToUpload.length, "files");
        console.log("[Dashboard] Files to upload:", filesToUpload.map(f => f.name));

        let successCount = 0;
        let failCount = 0;

        for (const file of filesToUpload) {
            console.log("[Dashboard] Uploading file:", file.name);
            const formData = new FormData();
            formData.append('file', file);
            try {
                const res = await api.post('/files/upload', formData);
                console.log("[Dashboard] Upload success:", res.data);
                successCount++;
            } catch (err) {
                console.error("[Dashboard] Upload failed for", file.name, err);
                failCount++;
            }
        }

        console.log(`[Dashboard] All uploads processed: ${successCount} succeeded, ${failCount} failed`);

        // Wait a moment for database to update, then refresh files
        if (refreshFiles) {
            console.log("[Dashboard] Waiting 500ms before refreshing files...");
            await new Promise(resolve => setTimeout(resolve, 500));
            console.log("[Dashboard] Calling refreshFiles after all uploads");
            try {
                await refreshFiles();
                console.log("[Dashboard] Files refreshed successfully");
            } catch (error) {
                console.error("[Dashboard] Error refreshing files:", error);
            }
        }
    };

    return (
        <Box sx={{ maxWidth: 1000, mx: 'auto', py: 8, px: 4, textAlign: 'center' }}>
            <Typography variant="h4" fontWeight="bold" gutterBottom sx={{ color: '#1a2027' }}>
                中再寿险智能信息提取系统
            </Typography>
            <Typography variant="subtitle1" color="textSecondary" sx={{ mb: 6 }}>
                将非结构化文档转化为结构化数据。<br />
                轻松、精准且支持人工核验。
            </Typography>

            {/* Step 1: Schema */}
            <Paper sx={{ p: 4, mb: 3, borderRadius: 4, textAlign: 'left', position: 'relative', boxShadow: '0 4px 20px rgba(0,0,0,0.05)' }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <Box sx={{ display: 'flex', gap: 2 }}>
                        <Box sx={{
                            width: 32, height: 32, borderRadius: '50%', bgcolor: '#e3f2fd', color: '#1976d2',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold'
                        }}>
                            1
                        </Box>
                        <Box>
                            <Typography variant="h6" fontWeight="bold">定义提取模式 (Schema)</Typography>
                            <Typography variant="body2" color="textSecondary" sx={{ mt: 0.5 }}>
                                告诉 AI 需要查找的内容。创建精准的定义以获取准确的数据。
                            </Typography>

                            <Box sx={{ mt: 2 }}>
                                <Button
                                    variant="outlined"
                                    startIcon={<SettingsIcon />}
                                    onClick={() => setOpenSchemaDialog(true)}
                                    sx={{ borderRadius: 2, bgcolor: '#f5f5f5', border: 'none', color: '#333', '&:hover': { bgcolor: '#e0e0e0', border: 'none' } }}
                                >
                                    配置模式 {selectedSchema ? (() => { try { const parsed = JSON.parse(selectedSchema.content); return `(${Array.isArray(parsed) ? parsed.length : (Array.isArray(parsed?.fields) ? parsed.fields.length : 0)})`; } catch { return ''; } })() : ''}
                                </Button>
                                {selectedSchema && (
                                    <Chip label={selectedSchema.name} sx={{ ml: 1 }} />
                                )}
                            </Box>
                        </Box>
                    </Box>
                    <Button size="small" sx={{ color: '#999' }}>设置</Button>
                </Box>
            </Paper>

            {/* Step 2: Upload */}
            <Paper sx={{ p: 4, borderRadius: 4, textAlign: 'left', position: 'relative', boxShadow: '0 4px 20px rgba(0,0,0,0.05)' }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 3 }}>
                    <Box sx={{ display: 'flex', gap: 2 }}>
                        <Box sx={{
                            width: 32, height: 32, borderRadius: '50%', bgcolor: '#e3f2fd', color: '#1976d2',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold'
                        }}>
                            2
                        </Box>
                        <Box>
                            <Typography variant="h6" fontWeight="bold">上传文件</Typography>
                            <Typography variant="body2" color="textSecondary" sx={{ mt: 0.5 }}>
                                拖放 PDF、图片或文本文件。支持批量处理文件夹。
                            </Typography>
                        </Box>
                    </Box>
                    <Button size="small" sx={{ color: '#999' }}>操作</Button>
                </Box>

                <FileUploader onUpload={handleUpload} />
            </Paper>

            {/* Schema Dialog */}
            <Dialog
                open={openSchemaDialog}
                onClose={() => setOpenSchemaDialog(false)}
                maxWidth="md"
                fullWidth
            >
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', p: 2, borderBottom: '1px solid #eee' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <SettingsIcon color="primary" />
                        <Typography variant="h6">提取模式 (Schema)</Typography>
                    </Box>
                    <IconButton onClick={() => setOpenSchemaDialog(false)}>
                        <CloseIcon />
                    </IconButton>
                </Box>
                <DialogContent sx={{ p: 0 }}>
                    <SchemaBuilder onSave={handleSaveSchema} initialSchema={selectedSchema} />
                </DialogContent>
            </Dialog>
        </Box>
    );
};

export default Dashboard;
