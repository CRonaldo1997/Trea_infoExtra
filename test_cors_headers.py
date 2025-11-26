import requests

# Test if CORS headers are present
url = "http://localhost:8000/files/"
headers = {
    "Origin": "http://localhost:5173",
    "Authorization": "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJqaWFuZ2pvbmciLCJleHAiOjE3MzI0MDM0MjJ9.dummy"
}

print("Testing CORS headers on GET /files/...")
response = requests.get(url, headers=headers)
print(f"Status: {response.status_code}")
print(f"Access-Control-Allow-Origin: {response.headers.get('Access-Control-Allow-Origin', 'NOT PRESENT')}")
print(f"Access-Control-Allow-Credentials: {response.headers.get('Access-Control-Allow-Credentials', 'NOT PRESENT')}")
print()

# Test OPTIONS preflight
print("Testing OPTIONS preflight...")
headers_options = {
    "Origin": "http://localhost:5173",
    "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "authorization,content-type"
}
response = requests.options("http://localhost:8000/files/upload", headers=headers_options)
print(f"Status: {response.status_code}")
print(f"Access-Control-Allow-Origin: {response.headers.get('Access-Control-Allow-Origin', 'NOT PRESENT')}")
print(f"Access-Control-Allow-Methods: {response.headers.get('Access-Control-Allow-Methods', 'NOT PRESENT')}")
print(f"Access-Control-Allow-Headers: {response.headers.get('Access-Control-Allow-Headers', 'NOT PRESENT')}")
