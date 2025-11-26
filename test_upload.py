import requests
import os

# Login to get token
login_url = "http://localhost:8000/auth/token"
login_data = {"username": "jiangjong", "password": "123"}
response = requests.post(login_url, data=login_data)

if response.status_code != 200:
    print(f"Login failed: {response.status_code} - {response.text}")
    exit()

token = response.json()["access_token"]
headers = {"Authorization": f"Bearer {token}"}

# Create a dummy file
with open("test_file.txt", "w") as f:
    f.write("This is a test file content.")

# Upload file
upload_url = "http://localhost:8000/files/upload"
files = {"file": ("test_file.txt", open("test_file.txt", "rb"), "text/plain")}

print("Attempting upload...")
try:
    response = requests.post(upload_url, headers=headers, files=files)
    print(f"Status Code: {response.status_code}")
    print(f"Response: {response.text}")
except Exception as e:
    print(f"Error: {e}")

# Clean up
os.remove("test_file.txt")
