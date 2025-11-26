import requests
import os

# Login to get token
login_url = "http://localhost:8000/auth/token"
login_data = {"username": "jiangjong", "password": "123"}
response = requests.post(login_url, data=login_data)
token = response.json()["access_token"]
headers = {"Authorization": f"Bearer {token}"}

# Create a dummy file with Chinese name
filename = "测试文件.txt"
with open(filename, "w", encoding="utf-8") as f:
    f.write("This is a test file content.")

# Upload file
upload_url = "http://localhost:8000/files/upload"
files = {"file": (filename, open(filename, "rb"), "text/plain")}

print(f"Attempting upload for {filename}...")
try:
    response = requests.post(upload_url, headers=headers, files=files)
    print(f"Status Code: {response.status_code}")
    print(f"Response: {response.text}")
except Exception as e:
    print(f"Error: {e}")

# Clean up
os.remove(filename)
