"""
Migration script to add new columns to ModelConfig table
Run this once to update the database schema
"""
import sqlite3

# Connect to the database
conn = sqlite3.connect('database.db')
cursor = conn.cursor()

try:
    # Add name column
    cursor.execute("ALTER TABLE modelconfig ADD COLUMN name TEXT")
    print("Added 'name' column")
except sqlite3.OperationalError as e:
    print(f"Column 'name' might already exist: {e}")

try:
    # Add is_active column
    cursor.execute("ALTER TABLE modelconfig ADD COLUMN is_active BOOLEAN DEFAULT 0")
    print("Added 'is_active' column")
except sqlite3.OperationalError as e:
    print(f"Column 'is_active' might already exist: {e}")

try:
    # Add created_at column
    cursor.execute("ALTER TABLE modelconfig ADD COLUMN created_at TIMESTAMP")
    print("Added 'created_at' column")
except sqlite3.OperationalError as e:
    print(f"Column 'created_at' might already exist: {e}")

# Remove unique constraint from user_id (this requires recreating the table)
try:
    # Get existing data
    cursor.execute("SELECT id, user_id, api_key, model_name, base_url FROM modelconfig")
    existing_data = cursor.fetchall()
    
    # Drop old table
    cursor.execute("DROP TABLE IF EXISTS modelconfig_old")
    cursor.execute("ALTER TABLE modelconfig RENAME TO modelconfig_old")
    
    # Create new table without unique constraint
    cursor.execute("""
        CREATE TABLE modelconfig (
            id INTEGER PRIMARY KEY,
            user_id INTEGER NOT NULL,
            name TEXT,
            api_key TEXT NOT NULL,
            model_name TEXT DEFAULT 'Qwen/Qwen3-VL-235B-A22B-Instruct',
            base_url TEXT DEFAULT 'https://api-inference.modelscope.cn/v1/',
            is_active BOOLEAN DEFAULT 0,
            created_at TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES user(id)
        )
    """)
    
    # Migrate data
    from datetime import datetime
    for row in existing_data:
        id, user_id, api_key, model_name, base_url = row
        cursor.execute("""
            INSERT INTO modelconfig (id, user_id, name, api_key, model_name, base_url, is_active, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, (id, user_id, "Default", api_key, model_name, base_url, 1, datetime.utcnow()))
    
    # Drop old table
    cursor.execute("DROP TABLE modelconfig_old")
    print("Recreated table without unique constraint on user_id")
except Exception as e:
    print(f"Error recreating table: {e}")
    conn.rollback()
    raise

conn.commit()
conn.close()

print("Migration completed successfully!")
