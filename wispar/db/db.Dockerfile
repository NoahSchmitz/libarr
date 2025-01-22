FROM mariadb:10.11

ENV MYSQL_DATABASE wispar_db

COPY ./linux_mariadb_setup.sh /docker-entrypoint-initdb.d/