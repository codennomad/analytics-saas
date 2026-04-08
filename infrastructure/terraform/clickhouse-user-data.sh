#!/bin/bash
set -e

# Update system
apt-get update
apt-get upgrade -y

# Install ClickHouse
apt-get install -y apt-transport-https ca-certificates dirmngr
GNUPGHOME=$(mktemp -d)
gpg --no-default-keyring --keyring /usr/share/keyrings/clickhouse-keyring.gpg --keyserver hkp://keyserver.ubuntu.com:80 --recv-keys 8919F6BD2B48D754
rm -rf "$GNUPGHOME"

echo "deb [signed-by=/usr/share/keyrings/clickhouse-keyring.gpg] https://packages.clickhouse.com/deb stable main" | tee /etc/apt/sources.list.d/clickhouse.list

apt-get update
apt-get install -y clickhouse-server clickhouse-client

# Configure ClickHouse
cat > /etc/clickhouse-server/config.d/listen.xml <<EOF
<clickhouse>
    <listen_host>0.0.0.0</listen_host>
    <http_port>8123</http_port>
    <tcp_port>9000</tcp_port>
</clickhouse>
EOF

# Start ClickHouse
systemctl enable clickhouse-server
systemctl start clickhouse-server

# Wait for ClickHouse to start
sleep 10

# Create analytics database and user
clickhouse-client --query "CREATE DATABASE IF NOT EXISTS analytics"
clickhouse-client --query "CREATE USER IF NOT EXISTS analytics IDENTIFIED BY 'CHANGE_THIS_PASSWORD'"
clickhouse-client --query "GRANT ALL ON analytics.* TO analytics"

echo "ClickHouse installation complete for ${environment}"
