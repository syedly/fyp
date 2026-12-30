import os

# mem0 reads this once, on its first import. Left on, it reports usage to a third party and keeps a lock file on disk
# that lets only one chat at a time save memories ("Storage folder ... is already accessed").
os.environ["MEM0_TELEMETRY"] = "false"
