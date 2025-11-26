import React, { useState, useEffect, useRef } from 'react';
import { Box, TextField, Button, IconButton, Typography, Select, MenuItem, FormControl, InputLabel, Paper, Divider } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import SaveIcon from '@mui/icons-material/Save';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import Inventory2Icon from '@mui/icons-material/Inventory2';
import * as XLSX from 'xlsx';
import api from '../api/axios';

const SchemaBuilder = ({ onSave, initialSchema }) => {
    const [fields, setFields] = useState([{ key: '', prompt: '', type: 'STRING' }]);
    const [schemaName, setSchemaName] = useState('');
    const [presets, setPresets] = useState([]);
    const [selectedPreset, setSelectedPreset] = useState('');
    const [systemPrompt, setSystemPrompt] = useState('You are an intelligent document extraction assistant. Always return a valid JSON object (no extra text, no code fences). Use EXACT field names from the provided list as keys. JSON only.');
    const fileInputRef = useRef(null);

    useEffect(() => {
        fetchPresets();
        if (initialSchema) {
            setSchemaName(initialSchema.name);
            setSelectedPreset(initialSchema.id);
            try {
                const parsed = JSON.parse(initialSchema.content);
                if (Array.isArray(parsed)) {
                    setFields(parsed);
                    // keep default systemPrompt
                } else if (parsed && typeof parsed === 'object') {
                    if (Array.isArray(parsed.fields)) setFields(parsed.fields);
                    if (parsed.system_prompt) setSystemPrompt(parsed.system_prompt);
                }
            } catch (e) {
                console.error("Failed to parse schema content", e);
            }
        }
    }, [initialSchema]);

    const fetchPresets = async () => {
        try {
            const res = await api.get('/schemas/');
            setPresets(res.data);
        } catch (err) {
            console.error(err);
        }
    };

    const handlePresetChange = (event) => {
        const schemaId = event.target.value;
        setSelectedPreset(schemaId);
        const schema = presets.find(p => p.id === schemaId);
        if (schema) {
            setSchemaName(schema.name);
            try {
                const parsed = JSON.parse(schema.content);
                if (Array.isArray(parsed)) {
                    setFields(parsed);
                    // reset to default when old schema has no system_prompt
                    setSystemPrompt('You are an intelligent document extraction assistant. Always return a valid JSON object (no extra text, no code fences). Use EXACT field names from the provided list as keys. JSON only.');
                } else if (parsed && typeof parsed === 'object') {
                    if (Array.isArray(parsed.fields)) setFields(parsed.fields);
                    setSystemPrompt(parsed.system_prompt || 'You are an intelligent document extraction assistant. Always return a valid JSON object (no extra text, no code fences). Use EXACT field names from the provided list as keys. JSON only.');
                }
            } catch (e) {
                console.error(e);
            }
        }
    };

    const handleDeletePreset = async () => {
        if (!selectedPreset) return;
        if (window.confirm('Are you sure you want to delete this preset?')) {
            try {
                await api.delete(`/schemas/${selectedPreset}`);
                setSelectedPreset('');
                setSchemaName('');
                setFields([{ key: '', prompt: '', type: 'STRING' }]);
                fetchPresets();
            } catch (err) {
                console.error(err);
            }
        }
    };

    const handleAddField = () => {
        setFields([...fields, { key: '', prompt: '', type: 'STRING' }]);
    };

    const handleRemoveField = (index) => {
        const newFields = fields.filter((_, i) => i !== index);
        setFields(newFields);
    };

    const handleChange = (index, field, value) => {
        const newFields = [...fields];
        newFields[index][field] = value;
        setFields(newFields);
    };

    const handleSave = () => {
        const schemaContent = JSON.stringify({ system_prompt: systemPrompt, fields });

        // Check if we are using an existing, unmodified preset
        if (selectedPreset) {
            const preset = presets.find(p => p.id === selectedPreset);
            if (preset) {
                // Normalize for comparison (parse and stringify to ensure consistent formatting)
                const currentContent = JSON.stringify({ system_prompt: systemPrompt, fields });
                const presetContent = JSON.stringify(JSON.parse(preset.content));

                if (preset.name === schemaName && currentContent === presetContent) {
                    onSave(preset, false); // false = do not create new
                    return;
                }
            }
        }

        onSave({ name: schemaName || 'New Schema', content: schemaContent }, true); // true = create new
    };

    const handleSavePreset = async () => {
        const name = prompt("Enter preset name:", schemaName);
        if (!name) return;

        // Check for duplicate name
        if (presets.some(p => p.name === name)) {
            alert("A preset with this name already exists. Please choose a different name.");
            return;
        }

        try {
            const schemaContent = JSON.stringify({ system_prompt: systemPrompt, fields });
            const res = await api.post('/schemas/', { name, content: schemaContent });

            // Update state
            setSchemaName(name);
            await fetchPresets(); // Refresh list
            setSelectedPreset(res.data.id); // Select the new one

        } catch (err) {
            console.error("Failed to save preset:", err);
            const errMsg = err.response?.data?.detail || err.message || "Failed to save preset";
            alert(`Error: ${errMsg}`);
        }
    };

    const handleImportClick = () => {
        fileInputRef.current.click();
    };

    const handleFileUpload = (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (evt) => {
            const bstr = evt.target.result;
            const wb = XLSX.read(bstr, { type: 'binary' });
            const wsname = wb.SheetNames[0];
            const ws = wb.Sheets[wsname];
            const data = XLSX.utils.sheet_to_json(ws, { header: 1 });

            // Assuming format: [Header, Header, Header]
            // [Key, Prompt, Type]
            // Skip header row if present (simple check)
            const newFields = [];
            data.forEach((row, index) => {
                if (index === 0 && (row[0] === '字段名' || row[0] === 'Key')) return; // Skip header
                if (row.length >= 2) {
                    let type = 'STRING';
                    if (row[2]) {
                        const t = row[2].toString().toUpperCase();
                        if (['STRING', 'NUMBER', 'DATE'].includes(t)) {
                            type = t;
                        }
                    }
                    newFields.push({
                        key: row[0] || '',
                        prompt: row[1] || '',
                        type: type
                    });
                }
            });

            if (newFields.length > 0) {
                setFields([...fields, ...newFields]);
            }
        };
        reader.readAsBinaryString(file);
        // Reset input
        e.target.value = null;
    };

    return (
        <Box sx={{ p: 3, bgcolor: '#fff' }}>
            {/* Header Bar */}
            <Box sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 2,
                mb: 4,
                bgcolor: '#f8f9fa',
                p: 1.5,
                borderRadius: 2,
                border: '1px solid #eee'
            }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: '#666', minWidth: 60 }}>
                    <Inventory2Icon fontSize="small" />
                    <Typography variant="body2">预设</Typography>
                </Box>
                <Divider orientation="vertical" flexItem />
                <FormControl size="small" sx={{ flex: 1, minWidth: 200 }}>
                    <Select
                        displayEmpty
                        value={selectedPreset}
                        onChange={handlePresetChange}
                        renderValue={(selected) => {
                            if (!selected) {
                                return <Typography color="textSecondary">选择保存的预设...</Typography>;
                            }
                            return presets.find(p => p.id === selected)?.name;
                        }}
                        sx={{ bgcolor: 'white', '& .MuiOutlinedInput-notchedOutline': { border: 'none' } }}
                    >
                        <MenuItem disabled value="">
                            <em>选择保存的预设...</em>
                        </MenuItem>
                        {presets.map((preset) => (
                            <MenuItem key={preset.id} value={preset.id}>{preset.name}</MenuItem>
                        ))}
                    </Select>
                </FormControl>
                {selectedPreset && (
                    <IconButton
                        onClick={handleDeletePreset}
                        size="small"
                        sx={{ color: '#ef5350', bgcolor: '#ffebee', '&:hover': { bgcolor: '#ffcdd2' } }}
                    >
                        <DeleteIcon fontSize="small" />
                    </IconButton>
                )}
                <Divider orientation="vertical" flexItem />
                <Button
                    startIcon={<UploadFileIcon />}
                    onClick={handleImportClick}
                    sx={{ color: '#666', textTransform: 'none' }}
                >
                    导入
                </Button>
                <input
                    type="file"
                    ref={fileInputRef}
                    style={{ display: 'none' }}
                    accept=".xlsx, .xls"
                    onChange={handleFileUpload}
                />
                <Button
                    startIcon={<SaveIcon />}
                    onClick={handleSavePreset}
                    variant="contained"
                    size="small"
                    sx={{ bgcolor: '#e3f2fd', color: '#1976d2', boxShadow: 'none', '&:hover': { bgcolor: '#bbdefb', boxShadow: 'none' } }}
                >
                    保存为预设
                </Button>
            </Box>

            <Typography variant="body2" color="textSecondary" sx={{ mb: 3 }}>
                定义系统提示词与数据键。系统提示词用于统一约束模型行为，字段描述用于指导具体提取。
            </Typography>

            {/* System Prompt Editor */}
            <Paper sx={{ p: 2, mb: 3, borderRadius: 2, border: '1px solid #eee', bgcolor: '#fafafa' }}>
                <Typography variant="caption" color="textSecondary" fontWeight="bold" sx={{ mb: 1, display: 'block' }}>系统提示词 (System Prompt)</Typography>
                <TextField
                    fullWidth
                    multiline
                    minRows={3}
                    value={systemPrompt}
                    onChange={(e) => setSystemPrompt(e.target.value)}
                    placeholder="例如：你是一个稳健的文档信息抽取助手，只返回JSON对象，不包含其他文本。"
                    size="small"
                    sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2, bgcolor: 'white' } }}
                />
            </Paper>

            {/* Fields List */}
            <Box sx={{ maxHeight: '60vh', overflow: 'auto' }}>
                {fields.map((field, index) => (
                    <Box key={index} sx={{ display: 'flex', gap: 2, mb: 3, alignItems: 'flex-start' }}>
                        <Box sx={{ flex: 1 }}>
                            <Typography variant="caption" color="textSecondary" fontWeight="bold" sx={{ mb: 0.5, display: 'block' }}>键名 (KEY)</Typography>
                            <TextField
                                fullWidth
                                value={field.key}
                                onChange={(e) => handleChange(index, 'key', e.target.value)}
                                placeholder="例如：条款名称"
                                size="small"
                                sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2 } }}
                            />
                        </Box>
                        <Box sx={{ flex: 2 }}>
                            <Typography variant="caption" color="textSecondary" fontWeight="bold" sx={{ mb: 0.5, display: 'block' }}>描述 (PROMPT)</Typography>
                            <TextField
                                fullWidth
                                value={field.prompt}
                                onChange={(e) => handleChange(index, 'prompt', e.target.value)}
                                placeholder="例如：该条款的名称是什么？"
                                size="small"
                                sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2 } }}
                            />
                        </Box>
                        <Box sx={{ width: 140 }}>
                            <Typography variant="caption" color="textSecondary" fontWeight="bold" sx={{ mb: 0.5, display: 'block' }}>类型</Typography>
                            <FormControl fullWidth size="small">
                                <Select
                                    value={field.type}
                                    onChange={(e) => handleChange(index, 'type', e.target.value)}
                                    sx={{ borderRadius: 2 }}
                                >
                                    <MenuItem value="STRING">STRING</MenuItem>
                                    <MenuItem value="NUMBER">NUMBER</MenuItem>
                                    <MenuItem value="DATE">DATE</MenuItem>
                                </Select>
                            </FormControl>
                        </Box>
                        <IconButton onClick={() => handleRemoveField(index)} sx={{ mt: 3, color: '#e0e0e0', '&:hover': { color: '#f44336' } }}>
                            <DeleteIcon />
                        </IconButton>
                    </Box>
                ))}
            </Box>

            {/* Add Button */}
            <Button
                fullWidth
                startIcon={<AddIcon />}
                onClick={handleAddField}
                sx={{
                    mt: 1,
                    border: '1px dashed #e0e0e0',
                    py: 1.5,
                    color: '#999',
                    borderRadius: 2,
                    '&:hover': { border: '1px dashed #1976d2', color: '#1976d2', bgcolor: 'transparent' }
                }}
            >
                添加新字段
            </Button>

            {/* Footer */}
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 4, pt: 2, borderTop: '1px solid #f5f5f5' }}>
                <Button
                    variant="contained"
                    onClick={handleSave}
                    size="large"
                    sx={{ borderRadius: 5, px: 5, bgcolor: '#1976d2', boxShadow: 'none' }}
                >
                    完成
                </Button>
            </Box>
        </Box>
    );
};

export default SchemaBuilder;
