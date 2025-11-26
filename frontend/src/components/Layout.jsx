import React, { useState, useEffect } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
    Box,
    Drawer,
    Typography,
    Button,
    List,
    ListItem,
    ListItemText,
    ListItemIcon,
    Avatar,
    IconButton,
    Divider,
    CircularProgress
} from '@mui/material';
import DashboardIcon from '@mui/icons-material/Dashboard';
import InsertDriveFileIcon from '@mui/icons-material/InsertDriveFile';
import LogoutIcon from '@mui/icons-material/Logout';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import CloseIcon from '@mui/icons-material/Close';
import DownloadIcon from '@mui/icons-material/Download';
import SettingsIcon from '@mui/icons-material/Settings';
import api from '../api/axios';

const drawerWidth = 280;

const Layout = () => {
    const { logout, user } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const [files, setFiles] = useState([]);
    const [isExtracting, setIsExtracting] = useState(false);

    // Refresh files periodically or trigger via context/event
    useEffect(() => {
        fetchFiles();
        const interval = setInterval(fetchFiles, 2000); // Poll every 2 seconds
        return () => clearInterval(interval);
    }, []);

    const fetchFiles = async () => {
        try {
            console.log("[Layout] Fetching files...");
            const res = await api.get('/files/');
            console.log("[Layout] Files fetched:", res.data.length, "files");
            console.log("[Layout] File data:", res.data);
            setFiles(res.data);
            // Check if any are processing
            const anyProcessing = res.data.some(f => f.status === 'processing');
            setIsExtracting(anyProcessing);
        } catch (err) {
            console.error("[Layout] Error fetching files:", err);
        }
    };

    const handleDeleteFile = async (e, fileId) => {
        e.stopPropagation();
        if (window.confirm('Delete this file?')) {
            try {
                await api.delete(`/files/${fileId}`);
                fetchFiles();
                if (location.pathname.includes(fileId)) {
                    navigate('/');
                }
            } catch (err) {
                console.error(err);
            }
        }
    };

    const handleClearAll = async () => {
        if (window.confirm('Delete ALL files? This cannot be undone.')) {
            try {
                await api.delete('/files/');
                fetchFiles();
                navigate('/');
            } catch (err) {
                console.error(err);
            }
        }
    };

    const handleStartExtraction = async () => {
        try {
            setIsExtracting(true);
            const schemasRes = await api.get('/schemas/');
            if (schemasRes.data.length === 0) {
                alert("Please create a schema first!");
                setIsExtracting(false);
                return;
            }
            let schemaId = schemasRes.data[0].id;
            try {
                const activeId = sessionStorage.getItem('activeSchemaId');
                if (activeId) schemaId = parseInt(activeId, 10);
            } catch {}

            let filesToProcess = files.filter(f => f.status === 'uploaded' || f.status === 'failed');
            try {
                const match = location.pathname.match(/\/results\/(\d+)/);
                const selectedId = match ? parseInt(match[1], 10) : null;
                if (selectedId) {
                    const selectedFile = files.find(f => f.id === selectedId);
                    if (selectedFile && selectedFile.status === 'completed') {
                        filesToProcess = [selectedFile, ...filesToProcess.filter(f => f.id !== selectedFile.id)];
                    }
                }
            } catch {}

            if (filesToProcess.length === 0) {
                alert("No files to process (or all already completed).");
                setIsExtracting(false);
                return;
            }

            // Process files in batches of 3 to allow concurrency
            const batchSize = 3;
            for (let i = 0; i < filesToProcess.length; i += batchSize) {
                const batch = filesToProcess.slice(i, i + batchSize);
                await Promise.all(batch.map(file =>
                    api.post(`/extraction/extract/${file.id}?schema_id=${schemaId}`)
                        .catch(err => console.error(`Failed to start extraction for ${file.id}`, err))
                ));
            }

            // We rely on polling to update status
        } catch (err) {
            console.error(err);
            setIsExtracting(false);
        }
    };

    const getStatusIcon = (status) => {
        switch (status) {
            case 'processing':
                return <CircularProgress size={16} />;
            case 'completed':
                return <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: '#4caf50' }} />; // Green dot
            case 'reviewed':
                return <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: '#2196f3' }} />; // Blue dot
            case 'failed':
                return <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: '#f44336' }} />; // Red dot
            default:
                return <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: '#bdbdbd' }} />; // Grey dot
        }
    };

    const handleExport = async () => {
        try {
            const response = await api.get('/extraction/export_all', {
                responseType: 'blob',
            });

            const url = window.URL.createObjectURL(new Blob([response.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', 'extraction_results.csv');
            document.body.appendChild(link);
            link.click();
            link.remove();
        } catch (err) {
            console.error("Export failed:", err);
            alert("导出失败");
        }
    };

    return (
        <Box sx={{ display: 'flex', bgcolor: '#f8f9fa', minHeight: '100vh' }}>
            <Drawer
                variant="permanent"
                sx={{
                    width: drawerWidth,
                    flexShrink: 0,
                    [`& .MuiDrawer-paper`]: {
                        width: drawerWidth,
                        boxSizing: 'border-box',
                        bgcolor: '#f5f7fa',
                        borderRight: '1px solid #e0e0e0',
                        display: 'flex',
                        flexDirection: 'column'
                    },
                }}
            >
                {/* Header */}
                <Box sx={{ p: 3, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Box sx={{ bgcolor: '#1976d2', color: 'white', p: 0.5, borderRadius: 1 }}>
                            <DashboardIcon fontSize="small" />
                        </Box>
                        <Typography variant="subtitle1" fontWeight="bold" sx={{ color: '#333' }}>
                            中再寿险智能信息提取系统
                        </Typography>
                    </Box>
                    <IconButton
                        size="small"
                        onClick={handleClearAll}
                        sx={{
                            border: '1px solid #e0e0e0',
                            borderRadius: '50%',
                            '&:hover': { bgcolor: '#ffebee', color: '#d32f2f', borderColor: '#d32f2f' }
                        }}
                    >
                        <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                </Box>

                {/* File List Area */}
                <Box sx={{ flex: 1, overflow: 'auto', p: 2 }}>
                    {files.length === 0 ? (
                        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', mt: 10, opacity: 0.5 }}>
                            <InsertDriveFileIcon sx={{ fontSize: 48, mb: 1 }} />
                            <Typography variant="body2">暂无文件</Typography>
                        </Box>
                    ) : (
                        <List>
                            {files.map((file) => (
                                <ListItem
                                    key={file.id}
                                    button
                                    onClick={() => navigate(`/results/${file.id}`)}
                                    sx={{
                                        borderRadius: 2,
                                        mb: 1,
                                        bgcolor: location.pathname.includes(file.id) ? '#e3f2fd' : 'transparent',
                                        '&:hover .delete-btn': { opacity: 1 }
                                    }}
                                    secondaryAction={
                                        <IconButton
                                            edge="end"
                                            size="small"
                                            className="delete-btn"
                                            onClick={(e) => handleDeleteFile(e, file.id)}
                                            sx={{
                                                opacity: 0,
                                                transition: 'opacity 0.2s',
                                                bgcolor: '#ffebee',
                                                color: '#d32f2f',
                                                width: 24,
                                                height: 24,
                                                '&:hover': { bgcolor: '#ffcdd2' }
                                            }}
                                        >
                                            <CloseIcon sx={{ fontSize: 14 }} />
                                        </IconButton>
                                    }
                                >
                                    <ListItemIcon sx={{ minWidth: 40, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                        {getStatusIcon(file.status)}
                                    </ListItemIcon>
                                    <ListItemText
                                        primary={file.filename}
                                        primaryTypographyProps={{ noWrap: true, variant: 'body2' }}
                                        secondary={
                                            file.status === 'processing' ? '处理中...' :
                                                file.status === 'completed' ? '待审核' :
                                                    file.status === 'reviewed' ? '已审核' :
                                                        file.status === 'failed' ? '失败' : '排队中'
                                        }
                                        secondaryTypographyProps={{ variant: 'caption', color: file.status === 'processing' ? 'primary' : 'textSecondary' }}
                                    />
                                </ListItem>
                            ))}
                        </List>
                    )}
                </Box>

                {/* Bottom Area */}
                <Box sx={{ p: 2, borderTop: '1px solid #e0e0e0', bgcolor: '#fff' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
                        <Avatar sx={{ width: 32, height: 32, bgcolor: '#e0e0e0', color: '#666', mr: 1 }}>
                            {user?.username?.[0]?.toUpperCase()}
                        </Avatar>
                        <Box sx={{ flex: 1 }}>
                            <Typography variant="subtitle2">{user?.username}</Typography>
                            <Typography variant="caption" color="textSecondary">已登录</Typography>
                        </Box>
                        <IconButton size="small" onClick={logout}>
                            <LogoutIcon fontSize="small" />
                        </IconButton>
                    </Box>

                    <Button
                        variant="outlined"
                        fullWidth
                        size="medium"
                        startIcon={<SettingsIcon />}
                        sx={{
                            mb: 2,
                            borderRadius: 5,
                            textTransform: 'none',
                            borderColor: '#bdbdbd',
                            color: '#666',
                            '&:hover': { borderColor: '#757575', bgcolor: '#f5f5f5' },
                            boxShadow: 'none'
                        }}
                        onClick={() => navigate('/config')}
                    >
                        模型配置
                    </Button>

                    <Button
                        variant="contained"
                        fullWidth
                        size="large"
                        startIcon={isExtracting ? <CircularProgress size={20} color="inherit" /> : <PlayArrowIcon />}
                        disabled={isExtracting}
                        sx={{
                            borderRadius: 5,
                            textTransform: 'none',
                            bgcolor: '#64b5f6',
                            '&:hover': { bgcolor: '#42a5f5' },
                            boxShadow: 'none'
                        }}
                        onClick={handleStartExtraction}
                    >
                        {isExtracting ? '处理中...' : '开始提取'}
                    </Button>

                    <Button
                        variant="outlined"
                        fullWidth
                        size="large"
                        startIcon={<DownloadIcon />}
                        sx={{
                            mt: 2,
                            borderRadius: 5,
                            textTransform: 'none',
                            borderColor: '#64b5f6',
                            color: '#1976d2',
                            '&:hover': { borderColor: '#42a5f5', bgcolor: '#e3f2fd' },
                            boxShadow: 'none'
                        }}
                        onClick={handleExport}
                    >
                        导出结果
                    </Button>
                </Box>
            </Drawer>

            <Box component="main" sx={{ flexGrow: 1, p: 0, overflow: 'auto' }}>
                <Outlet context={{ refreshFiles: fetchFiles, files }} />
            </Box>
        </Box>
    );
};

export default Layout;
