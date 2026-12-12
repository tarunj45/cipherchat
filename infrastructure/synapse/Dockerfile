FROM matrixdotorg/synapse:v1.167.0

RUN python3 -m pip install --no-cache-dir synapse-s3-storage-provider==1.7.0
COPY configure.py /opt/cipherchat/configure.py
ENTRYPOINT ["/usr/local/bin/python3", "/opt/cipherchat/configure.py"]
