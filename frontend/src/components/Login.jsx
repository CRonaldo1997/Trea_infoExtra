import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { Container, Box, TextField, Button, Typography, Paper, Link } from '@mui/material';

const Login = () => {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [isRegister, setIsRegister] = useState(false);
    const { login, register } = useAuth();
    const navigate = useNavigate();
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setSuccess('');

        try {
            if (isRegister) {
                await register(username, password);
                setSuccess('Registration successful! Please sign in.');
                setIsRegister(false);
                setPassword('');
            } else {
                await login(username, password);
                navigate('/');
            }
        } catch (err) {
            console.error(err);
            const msg = err.response?.data?.detail
                || (err.response?.status === 401 ? 'Incorrect username or password' : null)
                || (err.message?.includes('Network') ? 'Unable to connect to backend' : null)
                || err.message
                || 'Login failed';
            if (isRegister) {
                setError(err.response?.data?.detail || 'Registration failed. Username might be taken.');
            } else {
                setError(msg);
            }
        }
    };

    return (
        <Container component="main" maxWidth="xs">
            <Box
                sx={{
                    marginTop: 8,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                }}
            >
                <Paper elevation={3} sx={{ p: 4, width: '100%' }}>
                    <Typography component="h1" variant="h5" align="center">
                        {isRegister ? 'Sign Up' : 'Sign In'}
                    </Typography>
                    <Box component="form" onSubmit={handleSubmit} sx={{ mt: 1 }}>
                        <TextField
                            margin="normal"
                            required
                            fullWidth
                            label="Username"
                            autoFocus
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                        />
                        <TextField
                            margin="normal"
                            required
                            fullWidth
                            label="Password"
                            type="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                        />
                        {error && (
                            <Typography color="error" variant="body2" sx={{ mt: 1 }}>
                                {error}
                            </Typography>
                        )}
                        {success && (
                            <Typography color="success.main" variant="body2" sx={{ mt: 1 }}>
                                {success}
                            </Typography>
                        )}
                        <Button
                            type="submit"
                            fullWidth
                            variant="contained"
                            sx={{ mt: 3, mb: 2 }}
                        >
                            {isRegister ? 'Sign Up' : 'Sign In'}
                        </Button>
                        <Box sx={{ textAlign: 'center' }}>
                            <Link
                                component="button"
                                variant="body2"
                                onClick={() => {
                                    setIsRegister(!isRegister);
                                    setError('');
                                    setSuccess('');
                                }}
                            >
                                {isRegister
                                    ? "Already have an account? Sign In"
                                    : "Don't have an account? Sign Up"}
                            </Link>
                        </Box>
                    </Box>
                </Paper>
            </Box>
        </Container>
    );
};

export default Login;
