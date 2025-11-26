import React, { useState, useEffect } from 'react';
import { Box, TextField, Button, Typography, Paper, Alert, IconButton, Select, MenuItem, FormControl, InputLabel } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import SaveIcon from '@mui/icons-material/Save';
import DeleteIcon from '@mui/icons-material/Delete';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import { useNavigate } from 'react-router-dom';
import api from '../api/axios';

const Config = () => {
    const navigate = useNavigate();
    const [configs, setConfigs] = useState([]);
    const [selectedConfigId, setSelectedConfigId] = useState('');
    const [formData, setFormData] = useState({
        name: '',
        base_url: '',
        api_key: '',
        model_name: ''
    });
    const [message, setMessage] = useState('');
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        fetchConfigs();
    }, []);

    const fetchConfigs = async () => {
        try {
            const res = await api.get('/config/');
            setConfigs(res.data);

            // Find and select the active config
            const activeConfig = res.data.find(c => c.is_active);
            if (activeConfig) {
                setSelectedConfigId(activeConfig.id);
                setFormData({
                    name: activeConfig.name,
                    base_url: activeConfig.base_url,
                    api_key: activeConfig.api_key,
                    model_name: activeConfig.model_name
                });
            }
        } catch (err) {
            console.error(err);
        }
    };

    const handleConfigSelect = (configId) => {
        setSelectedConfigId(configId);
        const config = configs.find(c => c.id === configId);
        if (config) {
            setFormData({
                name: config.name,
                base_url: config.base_url,
                api_key: config.api_key,
                model_name: config.model_name
            });
        }
    };

    const handleSave = async () => {
        try {
            setLoading(true);
            setMessage('');

            // Validate
            if (!formData.name || !formData.base_url || !formData.api_key || !formData.model_name) {
                setMessage('请填写所有字段');
                setLoading(false);
                return;
            }

            // Create new config
            await api.post('/config/', formData);
            setMessage('✓ 配置保存成功！');
            setTimeout(() => setMessage(''), 3000);

            // Refresh list
            await fetchConfigs();

            // Clear form
            setFormData({
                name: '',
                base_url: '',
                api_key: '',
                model_name: ''
            });
        } catch (err) {
            console.error(err);
            if (err.response?.data?.detail) {
                setMessage(`✗ ${err.response.data.detail}`);
            } else {
                setMessage('✗ 配置保存失败，请检查输入');
            }
        } finally {
            setLoading(false);
        }
    };

    const handleActivate = async () => {
        if (!selectedConfigId) {
            setMessage('请先选择一个配置');
            return;
        }

        try {
            await api.put(`/config/${selectedConfigId}/activate`);
            setMessage('✓ 配置已激活！');
            setTimeout(() => setMessage(''), 3000);
            await fetchConfigs();
        } catch (err) {
            console.error(err);
            setMessage('✗ 激活失败');
        }
    };

    const handleDelete = async () => {
        if (!selectedConfigId) {
            setMessage('请先选择一个配置');
            return;
        }

        if (!window.confirm('确定要删除这个配置吗？')) {
            return;
        }

        try {
            await api.delete(`/config/${selectedConfigId}`);
            setMessage('✓ 配置已删除！');
            setTimeout(() => setMessage(''), 3000);

            // Clear form and selection
            setSelectedConfigId('');
            setFormData({
                name: '',
                base_url: '',
                api_key: '',
                model_name: ''
            });

            await fetchConfigs();
        } catch (err) {
            console.error(err);
            setMessage('✗ 删除失败');
        }
    };

    const handleTest = async () => {
        try {
            setLoading(true);
            setMessage('');

            // Validate
            if (!formData.base_url || !formData.api_key || !formData.model_name) {
                setMessage('请填写 Base URL、API Key 和 Model Name');
                setLoading(false);
                return;
            }

            const response = await api.post('/config/test', formData);

            if (response.data.success) {
                setMessage(`✓ ${response.data.message}`);
            } else {
                setMessage(`✗ ${response.data.message}`);
            }
        } catch (err) {
            console.error(err);
            if (err.response?.data?.message) {
                setMessage(`✗ ${err.response.data.message}`);
            } else {
                setMessage('✗ 测试失败，请检查网络连接');
            }
        } finally {
            setLoading(false);
        }
    };

    return (
        <Box sx={{ minHeight: '100vh', bgcolor: '#f8f9fa', p: 4 }}>
            <Box sx={{ maxWidth: 800, mx: 'auto' }}>
                {/* Header */}
                <Box sx={{ display: 'flex', alignItems: 'center', mb: 3 }}>
                    <IconButton onClick={() => navigate('/')} sx={{ mr: 2 }}>
                        <ArrowBackIcon />
                    </IconButton>
                    <Typography variant="h4" fontWeight="bold" sx={{ color: '#1a2027' }}>
                        模型配置
                    </Typography>
                </Box>

                {/* Info Alert */}
                <Alert severity="info" sx={{ mb: 3 }}>
                    配置 OpenAI 兼容的模型接口。支持 OpenAI、ModelScope、阿里云等提供商。
                </Alert>

                {/* Config Selector */}
                {configs.length > 0 && (
                    <Paper elevation={0} sx={{ p: 3, mb: 3, borderRadius: 3, border: '1px solid #e0e0e0' }}>
                        <Typography variant="h6" gutterBottom sx={{ mb: 2, fontWeight: 600 }}>
                            选择配置
                        </Typography>
                        <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
                            <FormControl fullWidth>
                                <InputLabel>当前模型配置</InputLabel>
                                <Select
                                    value={selectedConfigId}
                                    onChange={(e) => handleConfigSelect(e.target.value)}
                                    label="当前模型配置"
                                >
                                    {configs.map(config => (
                                        <MenuItem key={config.id} value={config.id}>
                                            {config.name} {config.is_active && '(当前激活)'}
                                        </MenuItem>
                                    ))}
                                </Select>
                            </FormControl>
                            <Button
                                variant="contained"
                                onClick={handleActivate}
                                disabled={!selectedConfigId}
                                sx={{ minWidth: 100 }}
                            >
                                激活
                            </Button>
                            <IconButton
                                color="error"
                                onClick={handleDelete}
                                disabled={!selectedConfigId}
                            >
                                <DeleteIcon />
                            </IconButton>
                        </Box>
                    </Paper>
                )}

                {/* Main Config Card */}
                <Paper elevation={0} sx={{ p: 4, borderRadius: 3, border: '1px solid #e0e0e0' }}>
                    <Typography variant="h6" gutterBottom sx={{ mb: 3, fontWeight: 600 }}>
                        新建配置
                    </Typography>

                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        <TextField
                            label="配置名称"
                            value={formData.name}
                            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                            fullWidth
                            placeholder="例如：ModelScope Qwen"
                            helperText="为这个配置起一个便于识别的名称"
                        />

                        <TextField
                            label="Base URL"
                            value={formData.base_url}
                            onChange={(e) => setFormData({ ...formData, base_url: e.target.value })}
                            fullWidth
                            placeholder="https://api-inference.modelscope.cn/v1/"
                            helperText="API 基础地址，例如：https://api.openai.com/v1/ 或 https://api-inference.modelscope.cn/v1/"
                        />

                        <TextField
                            label="API Key"
                            value={formData.api_key}
                            onChange={(e) => setFormData({ ...formData, api_key: e.target.value })}
                            fullWidth
                            type="password"
                            placeholder="sk-... 或 ms-..."
                            helperText="您的 API 密钥，将被安全存储"
                        />

                        <TextField
                            label="Model Name"
                            value={formData.model_name}
                            onChange={(e) => setFormData({ ...formData, model_name: e.target.value })}
                            fullWidth
                            placeholder="Qwen/Qwen3-VL-235B-A22B-Instruct"
                            helperText="模型名称，例如：gpt-4o, Qwen/Qwen3-VL-235B-A22B-Instruct"
                        />
                    </Box>

                    {message && (
                        <Alert
                            severity={message.includes('✓') ? 'success' : 'error'}
                            sx={{ mt: 3 }}
                        >
                            {message}
                        </Alert>
                    )}

                    <Box sx={{ display: 'flex', gap: 2, mt: 4 }}>
                        <Button
                            variant="outlined"
                            onClick={handleTest}
                            disabled={loading}
                            startIcon={<CheckCircleIcon />}
                            sx={{
                                borderRadius: 2,
                                textTransform: 'none',
                                px: 3,
                                borderColor: '#4caf50',
                                color: '#4caf50',
                                '&:hover': { borderColor: '#45a049', bgcolor: '#f1f8f4' }
                            }}
                        >
                            {loading ? '测试中...' : '测试配置'}
                        </Button>
                        <Button
                            variant="contained"
                            onClick={handleSave}
                            disabled={loading}
                            startIcon={<SaveIcon />}
                            sx={{
                                borderRadius: 2,
                                textTransform: 'none',
                                px: 4,
                                bgcolor: '#1976d2',
                                '&:hover': { bgcolor: '#1565c0' }
                            }}
                        >
                            {loading ? '保存中...' : '保存新配置'}
                        </Button>
                        <Button
                            variant="outlined"
                            onClick={() => navigate('/')}
                            sx={{ borderRadius: 2, textTransform: 'none', px: 4 }}
                        >
                            取消
                        </Button>
                    </Box>
                </Paper>
            </Box>
        </Box>
    );
};

export default Config;
