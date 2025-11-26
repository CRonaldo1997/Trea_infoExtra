import React, { useState, useEffect, useRef } from 'react';
import { useParams, useOutletContext, useNavigate } from 'react-router-dom';
import { Box, Grid, Paper, Typography, TextField, Button, IconButton, Chip, Tooltip } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import ArrowBackIosIcon from '@mui/icons-material/ArrowBackIos';
import ArrowForwardIosIcon from '@mui/icons-material/ArrowForwardIos';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { motion } from 'framer-motion';
import SaveIcon from '@mui/icons-material/Save';
import api from '../api/axios';

const ResultViewer = () => {
    const { fileId } = useParams();
    const { files, refreshFiles } = useOutletContext();
    const navigate = useNavigate();
    const [previewUrls, setPreviewUrls] = useState([]);
    const [currentPage, setCurrentPage] = useState(0);
    const [results, setResults] = useState([]);
    const [highlightBox, setHighlightBox] = useState(null);
    const [highlightPage, setHighlightPage] = useState(null);
    const [highlightKey, setHighlightKey] = useState(null);
    const imageRef = useRef(null);
    const wrapperRef = useRef(null);
    const iframeRef = useRef(null);
    const scrollRef = useRef(null);

    useEffect(() => {
        setResults([]);
        setPreviewUrls([]);
        setCurrentPage(0);
        setHighlightBox(null);
        setHighlightKey(null);
        setHighlightPage(null);
        fetchData();
    }, [fileId]);

    // Effect for HTML highlighting
    useEffect(() => {
        if (iframeRef.current && previewUrls.length > 0 && previewUrls[0].endsWith('.html')) {
            let textToHighlight = '';
            if (highlightKey) {
                for (const result of results) {
                    const valObj = result.current_data[highlightKey];
                    if (valObj) {
                        if (typeof valObj === 'object' && valObj !== null) {
                            textToHighlight = String(valObj.source_text || valObj.value || '');
                        } else {
                            textToHighlight = String(valObj || '');
                        }
                        break;
                    }
                }
            }
            setTimeout(() => {
                if (iframeRef.current && iframeRef.current.contentWindow) {
                    iframeRef.current.contentWindow.postMessage({
                        type: 'highlight',
                        text: textToHighlight
                    }, '*');
                }
            }, 100);
        }
    }, [highlightKey, results, previewUrls]);

    useEffect(() => {
        if (!highlightBox) return;
        if (!imageRef.current || !scrollRef.current) return;
        if (previewUrls.length === 0 || previewUrls[0].endsWith('.html')) return;
        const img = imageRef.current;
        const container = scrollRef.current;
        const height = img.clientHeight || 0;
        const ymin = Array.isArray(highlightBox) ? Number(highlightBox[1]) : 0;
        const ymax = Array.isArray(highlightBox) ? Number(highlightBox[3]) : 0;
        const top = (ymin / 1000) * height;
        const boxHeight = ((ymax - ymin) / 1000) * height;
        const target = Math.max(0, top + boxHeight / 2 - (container.clientHeight || 0) / 2);
        try {
            container.scrollTo({ top: target, behavior: 'smooth' });
        } catch {
            container.scrollTop = target;
        }
    }, [highlightBox, currentPage, previewUrls]);

    const fetchData = async () => {
        try {
            // Fetch preview images
            const previewRes = await api.get(`/files/${fileId}/preview`);
            setPreviewUrls(previewRes.data);

            // Fetch results
            const res = await api.get(`/extraction/results/${fileId}`);
            if (res.data.length > 0) {
                const parsedResults = res.data.map(r => ({
                    ...r,
                    // Use corrected_data if available, otherwise result_data
                    current_data: r.corrected_data ? JSON.parse(r.corrected_data) : JSON.parse(r.result_data)
                }));
                setResults(parsedResults);
            } else {
                setResults([]);
            }
        } catch (err) {
            console.error(err);
        }
    };

    const handleSave = async () => {
        try {
            for (const result of results) {
                await api.put(`/extraction/results/${result.id}`, {
                    corrected_data: JSON.stringify(result.current_data)
                });
            }

            // Update file status to 'reviewed'
            await api.put(`/files/${fileId}`, { status: 'reviewed' });

            // Refresh file list
            if (refreshFiles) refreshFiles();

            alert('保存成功！');
        } catch (err) {
            console.error(err);
            alert('保存失败');
        }
    };

    const handleValueChange = (resultIndex, key, newValue) => {
        const newResults = [...results];
        const result = newResults[resultIndex];

        // Update the value inside the object structure
        if (result.current_data[key] && typeof result.current_data[key] === 'object') {
            result.current_data[key].value = newValue;
        } else {
            // Fallback for simple values or if structure is missing
            result.current_data[key] = { value: newValue, box_2d: null, page_num: null };
        }
        setResults(newResults);
    };

    const handleFieldClick = (key, valueObj) => {
        setHighlightKey(key);
        if (valueObj && typeof valueObj === 'object' && valueObj.box_2d) {
            setHighlightBox(valueObj.box_2d);
            if (valueObj.page_num !== undefined && valueObj.page_num !== null) {
                const page = parseInt(valueObj.page_num);
                setHighlightPage(page);
                setCurrentPage(page);
            } else {
                setHighlightPage(currentPage);
            }
        } else {
            setHighlightBox(null);
            setHighlightPage(null);
        }
    };

    const renderHighlights = () => {
        if (!imageRef.current || results.length === 0) return null;

        const img = imageRef.current;
        const width = img.clientWidth;
        const height = img.clientHeight;
        const wrapRect = wrapperRef.current ? wrapperRef.current.getBoundingClientRect() : null;
        const imgRect = imageRef.current ? imageRef.current.getBoundingClientRect() : null;
        const offsetX = wrapRect && imgRect ? (imgRect.left - wrapRect.left) : 0;
        const offsetY = wrapRect && imgRect ? (imgRect.top - wrapRect.top) : 0;

        // Collect all boxes for current page
        const boxesToRender = [];

        results.forEach(result => {
            Object.entries(result.current_data).forEach(([key, value]) => {
                if (value && typeof value === 'object' && value.box_2d) {
                    const page = value.page_num !== undefined ? parseInt(value.page_num) : 0; // Default to 0 if missing
                    if (page === currentPage) {
                        boxesToRender.push({ key, box: value.box_2d });
                    }
                }
            });
        });

        return boxesToRender.map(({ key, box }) => {
            const isSelected = key === highlightKey;
            const [xmin, ymin, xmax, ymax] = box;

            const top = offsetY + (ymin / 1000) * height;
            const left = offsetX + (xmin / 1000) * width;
            const boxWidth = ((xmax - xmin) / 1000) * width;
            const boxHeight = ((ymax - ymin) / 1000) * height;

            const color = isSelected ? '#f44336' : '#2196f3'; // Red if selected, Blue otherwise
            const zIndex = isSelected ? 10 : 5;

            return (
                <React.Fragment key={key}>
                    <div
                        style={{
                            position: 'absolute',
                            top: top,
                            left: left,
                            width: boxWidth,
                            height: boxHeight,
                            border: `2px solid ${color}`,
                            backgroundColor: isSelected ? 'rgba(244, 67, 54, 0.2)' : 'rgba(33, 150, 243, 0.05)',
                            pointerEvents: 'none',
                            zIndex: zIndex
                        }}
                    />
                    <div
                        style={{
                            position: 'absolute',
                            top: top - (isSelected ? 26 : 20),
                            left: left,
                            backgroundColor: color,
                            color: 'white',
                            padding: isSelected ? '2px 8px' : '1px 4px',
                            borderRadius: '4px',
                            fontSize: isSelected ? '12px' : '10px',
                            fontWeight: 'bold',
                            zIndex: zIndex + 1,
                            whiteSpace: 'nowrap',
                            boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
                            opacity: isSelected ? 1 : 0.8,
                            pointerEvents: 'none'
                        }}
                    >
                        {key}
                    </div>
                </React.Fragment>
            );
        });
    };

    const getDisplayValue = (val) => {
        if (val === null || val === undefined) return '';
        if (typeof val === 'object') {
            return val.value || '';
        }
        return val;
    };

    const getPageNum = (val) => {
        if (val && typeof val === 'object' && val.page_num !== undefined && val.page_num !== null) {
            return parseInt(val.page_num) + 1;
        }
        return null;
    };

    // Navigation Logic
    const currentIndex = files ? files.findIndex(f => f.id === parseInt(fileId)) : -1;
    const prevFile = currentIndex > 0 ? files[currentIndex - 1] : null;
    const nextFile = currentIndex >= 0 && currentIndex < files.length - 1 ? files[currentIndex + 1] : null;

    return (
        <Box sx={{ height: 'calc(100vh - 100px)', p: 3, bgcolor: '#f8f9fa' }}>
            {/* Top Navigation Bar */}
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 2, alignItems: 'center', gap: 2 }}>
                <Box sx={{ display: 'flex', gap: 1 }}>
                    <Tooltip title="上一份文件">
                        <span>
                            <IconButton
                                onClick={() => navigate(`/results/${prevFile.id}`)}
                                disabled={!prevFile}
                                sx={{ bgcolor: 'white', border: '1px solid #e0e0e0' }}
                            >
                                <ArrowBackIcon />
                            </IconButton>
                        </span>
                    </Tooltip>
                    <Tooltip title="下一份文件">
                        <span>
                            <IconButton
                                onClick={() => navigate(`/results/${nextFile.id}`)}
                                disabled={!nextFile}
                                sx={{ bgcolor: 'white', border: '1px solid #e0e0e0' }}
                            >
                                <ArrowForwardIcon />
                            </IconButton>
                        </span>
                    </Tooltip>
                </Box>
                <Button
                    variant="contained"
                    startIcon={<SaveIcon />}
                    onClick={handleSave}
                    sx={{ borderRadius: 2, textTransform: 'none', px: 3 }}
                >
                    保存
                </Button>
            </Box>

            <Grid container spacing={3} sx={{ height: 'calc(100% - 60px)' }} className="bg-gradient-to-b from-white/60 to-white">
                {/* Left: Document Preview - Dynamic Size */}
                <Grid item xs={12} md={previewUrls.length > 0 && previewUrls[0].endsWith('.html') ? 9 : 7} sx={{ height: '100%' }}>
                    <Paper elevation={0} sx={{ height: '100%', display: 'flex', flexDirection: 'column', borderRadius: 3, border: '1px solid #e0e0e0', overflow: 'hidden' }} className="rounded-2xl border-slate-200 shadow-sm bg-white/90">
                        {/* Header */}
                        <Box sx={{ p: 2, borderBottom: '1px solid #e0e0e0', bgcolor: 'white', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }} className="px-4 py-3">
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                <Typography variant="h6" sx={{ fontWeight: 600, color: '#1a2027' }}>
                                    文档预览
                                </Typography>
                                {previewUrls.length > 1 && (
                                    <Chip
                                        label={`${previewUrls.length} 页`}
                                        size="small"
                                        sx={{ bgcolor: '#e3f2fd', color: '#1976d2', fontWeight: 500 }}
                                    />
                                )}
                            </Box>
                        </Box>

                        {/* Document Display - Fixed Height */}
                        <Box sx={{
                            flex: 1,
                            position: 'relative',
                            bgcolor: '#fafafa',
                            overflow: 'auto',
                            minHeight: 0
                        }}>
                            {previewUrls.length > 0 ? (
                                previewUrls[0].endsWith('.html') ? (
                                    <motion.iframe
                                        ref={iframeRef}
                                        src={previewUrls[0]}
                                        style={{ width: '100%', height: '100%', border: 'none', background: 'white' }}
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        transition={{ duration: 0.25 }}
                                        title="Document Preview"
                                    />
                                ) : (
                                    <Box ref={scrollRef} className="w-full h-full flex justify-center items-center overflow-auto">
                                        <Box ref={wrapperRef} sx={{
                                            position: 'relative',
                                            maxWidth: '100%',
                                            maxHeight: '100%'
                                        }}>
                                            <motion.img
                                                ref={imageRef}
                                                src={previewUrls[currentPage]}
                                                alt={`Page ${currentPage + 1}`}
                                                style={{
                                                    maxWidth: '100%',
                                                    maxHeight: '100%',
                                                    display: 'block',
                                                    boxShadow: '0 4px 20px rgba(0,0,0,0.1)',
                                                    borderRadius: '4px'
                                                }}
                                                initial={{ opacity: 0 }}
                                                animate={{ opacity: 1 }}
                                                transition={{ duration: 0.25 }}
                                            />
                                            {renderHighlights()}
                                        </Box>
                                    </Box>
                                )
                            ) : (
                                <Box className="flex justify-center items-center h-full">
                                    <Typography className="text-slate-500">加载中...</Typography>
                                </Box>
                            )}
                        </Box>

                        {/* Page Navigation */}
                        {previewUrls.length > 1 && (
                            <Box sx={{
                                p: 2,
                                borderTop: '1px solid #e0e0e0',
                                bgcolor: 'white',
                                display: 'flex',
                                justifyContent: 'center',
                                alignItems: 'center',
                                gap: 3
                            }}>
                                <IconButton
                                    onClick={() => setCurrentPage(p => Math.max(0, p - 1))}
                                    disabled={currentPage === 0}
                                    sx={{
                                        bgcolor: '#f5f5f5',
                                        '&:hover': { bgcolor: '#e0e0e0' },
                                        '&:disabled': { bgcolor: '#fafafa' }
                                    }}
                                >
                                    <ArrowBackIosIcon fontSize="small" />
                                </IconButton>
                                <Typography sx={{ fontWeight: 500, color: '#333', minWidth: '100px', textAlign: 'center' }}>
                                    第 {currentPage + 1} 页 / 共 {previewUrls.length} 页
                                </Typography>
                                <IconButton
                                    onClick={() => setCurrentPage(p => Math.min(previewUrls.length - 1, p + 1))}
                                    disabled={currentPage === previewUrls.length - 1}
                                    sx={{
                                        bgcolor: '#f5f5f5',
                                        '&:hover': { bgcolor: '#e0e0e0' },
                                        '&:disabled': { bgcolor: '#fafafa' }
                                    }}
                                >
                                    <ArrowForwardIosIcon fontSize="small" />
                                </IconButton>
                            </Box>
                        )}
                    </Paper>
                </Grid>

                {/* Right: Extraction Results */}
                <Grid item xs={12} md={previewUrls.length > 0 && previewUrls[0].endsWith('.html') ? 3 : 5} sx={{ height: '100%' }}>
                    <Paper
                        elevation={0}
                        sx={{
                            height: '100%',
                            display: 'flex',
                            flexDirection: 'column',
                            borderRadius: 3,
                            border: '1px solid #e0e0e0',
                            overflow: 'hidden'
                        }}
                    >
                        {/* Header */}
                        <Box sx={{
                            p: 2,
                            borderBottom: '1px solid #e0e0e0',
                            bgcolor: 'white'
                        }}>
                            <Typography variant="h6" sx={{ fontWeight: 600, color: '#1a2027' }}>
                                提取的数据
                            </Typography>
                            <Typography variant="caption" sx={{ color: '#666', mt: 0.5, display: 'block' }}>
                                选择一个字段以高亮显示来源上下文
                            </Typography>
                        </Box>

                        {/* Results List */}
                        <Box sx={{ flex: 1, overflow: 'auto', p: 2, bgcolor: '#fff' }}>
                            {results.map((result, idx) => (
                                <Box key={idx} sx={{ mb: 4 }}>
                                    <Typography
                                        variant="caption"
                                        sx={{
                                            color: '#999',
                                            display: 'block',
                                            mb: 2,
                                            fontWeight: 500,
                                            px: 1
                                        }}
                                    >
                                        结果 #{idx + 1}
                                    </Typography>
                                    {Object.entries(result.current_data).map(([key, value]) => {
                                        const isActive = highlightKey === key;
                                        return (
                                            <Box
                                                key={key}
                                                sx={{
                                                    mb: 2,
                                                    position: 'relative',
                                                    pl: 2,
                                                    borderLeft: isActive ? '3px solid #2196f3' : '3px solid transparent',
                                                    transition: 'all 0.2s ease'
                                                }}
                                                onClick={() => handleFieldClick(key, value)}
                                            >
                                                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1, pr: 1 }}>
                                                    <Typography variant="subtitle2" sx={{
                                                        color: isActive ? '#2196f3' : '#444',
                                                        fontWeight: 600,
                                                        fontSize: '0.9rem'
                                                    }}>
                                                        {key}
                                                    </Typography>
                                                    {typeof value === 'object' && value?.source_text && (
                                                        <Tooltip title={value.source_text} placement="top" arrow>
                                                            <InfoOutlinedIcon sx={{ fontSize: 16, color: '#999' }} />
                                                        </Tooltip>
                                                    )}
                                                    {getPageNum(value) && (
                                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: '#999' }}>
                                                            <Typography variant="caption">
                                                                {getPageNum(value)} 页
                                                            </Typography>
                                                            {/* Icon placeholder if needed */}
                                                        </Box>
                                                    )}
                                                </Box>
                                                <TextField
                                                    hiddenLabel
                                                    value={getDisplayValue(value)}
                                                    onChange={(e) => handleValueChange(idx, key, e.target.value)}
                                                    fullWidth
                                                    multiline
                                                    size="small"
                                                    InputProps={{
                                                        style: {
                                                            fontSize: '14px',
                                                            backgroundColor: isActive ? '#fff' : '#f5f7fa',
                                                            borderRadius: '8px',
                                                            padding: '10px 12px',
                                                            lineHeight: 1.6
                                                        },
                                                        disableUnderline: true
                                                    }}
                                                    sx={{
                                                        '& .MuiOutlinedInput-root': {
                                                            p: 0,
                                                            '& fieldset': {
                                                                border: isActive ? '1px solid #2196f3' : '1px solid transparent',
                                                                borderRadius: '8px',
                                                                transition: 'all 0.2s ease'
                                                            },
                                                            '&:hover fieldset': {
                                                                borderColor: isActive ? '#2196f3' : '#e0e0e0'
                                                            },
                                                            '&.Mui-focused fieldset': {
                                                                borderColor: '#2196f3',
                                                                borderWidth: '1px'
                                                            }
                                                        }
                                                    }}
                                                />
                                            </Box>
                                        );
                                    })}
                                </Box>
                            ))}
                            {results.length === 0 && (
                                <Box sx={{
                                    textAlign: 'center',
                                    py: 8,
                                    color: '#999'
                                }}>
                                    <Typography variant="body2">暂无提取结果</Typography>
                                    <Typography variant="caption" sx={{ mt: 1, display: 'block' }}>
                                        请先运行信息提取
                                    </Typography>
                                </Box>
                            )}
                        </Box>
                    </Paper>
                </Grid>
            </Grid>
        </Box>
    );
};

export default ResultViewer;
