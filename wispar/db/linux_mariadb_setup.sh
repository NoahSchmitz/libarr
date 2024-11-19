#!/bin/bash

# Function to create the database and tables
create_db_and_tables() {
    echo "Creating the database 'wispar_db' and tables..."

    # Log into MariaDB and create database and tables
    mysql -u root -p -e "
        CREATE DATABASE IF NOT EXISTS wispar_db;
        USE wispar_db;
        
        CREATE TABLE IF NOT EXISTS users (
            id INT AUTO_INCREMENT PRIMARY KEY,
            first_name VARCHAR(255) NOT NULL,
            last_name VARCHAR(255) NOT NULL,
            username VARCHAR(255) NOT NULL
        );

        CREATE TABLE IF NOT EXISTS books (
            id INT AUTO_INCREMENT,
            title VARCHAR(255) NOT NULL,
            author VARCHAR(255),
            medium ENUM('Audiobook', 'Ebook') NOT NULL,
            isbn VARCHAR(17) NOT NULL,
            publication_date YEAR,
            language VARCHAR(255),
            filepath VARCHAR(255) NOT NULL,
            PRIMARY KEY(id, isbn)
        );

        CREATE TABLE IF NOT EXISTS checked_out (
            user_id INT NOT NULL,
            book_id INT NOT NULL,
            isbn VARCHAR(17) NOT NULL,
            PRIMARY KEY(user_id, book_id, isbn),
            FOREIGN KEY(user_id) REFERENCES users(id),
            FOREIGN KEY(book_id, isbn) REFERENCES books(id, isbn)
        );
    "
    echo "Database 'wispar_db' and tables 'users', 'books', and 'checked_out' created successfully."
}

start_mariadb() {
    # Start mariadb and enable service
    sudo systemctl start mariadb

    # uncomment this line below if you want mariadb to start every time that your computer/linux system boots up
    # sudo systemctl enable mariadb

    # Set a root password for MariaDB
    echo "changing password for root"
    sudo mysql -u root -e "SET PASSWORD FOR 'root'@'localhost' = PASSWORD('password');" # change the text in the quotes where it currently is all lower case 'password' to whatever password you'd like

    # Remove test databases (optional), we don't need to worry about this for now.
    # sudo mysql -u root -e "DROP DATABASE IF EXISTS test;"
    # sudo mysql -u root -e "DELETE FROM mysql.db WHERE Db='test' OR Db='test_%';"

    # Reload privileges
    sudo mysql -u root -e "FLUSH PRIVILEGES;"

    echo "MariaDB started and secured successfully."
}

# Main script logic
OS_NAME=$(uname -s)
if [[ "$OS_NAME" == "Linux" ]]; then
    # Ensure MariaDB is running
    start_mariadb
    if systemctl status mariadb | grep -q "active (running)"; then

        # Log in as root and create the database and tables, otherwise tell user it failed
        if ! create_db_and_tables; then
            echo 'Failed to create database and/or tables'
            return 1
        fi
    else
        echo "MariaDB is not running. Please start MariaDB and try again."
        exit 1
    fi
    echo 'Setup complete.'
fi
