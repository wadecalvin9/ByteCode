//go:build !windows
// +build !windows

package pty

import (
	"bytes"
	"io"
	"os/exec"
)

type pipeBackend struct {
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	reader io.Reader
}

func startBackend(shell string, cols, rows int) (backend, error) {
	cmd := exec.Command("/bin/sh", "-i")
	if shell == "bash" {
		cmd = exec.Command("/bin/bash", "-i")
	}
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	return &pipeBackend{
		cmd:    cmd,
		stdin:  stdin,
		reader: io.MultiReader(stdout, stderr),
	}, nil
}

func (p *pipeBackend) Read(b []byte) (int, error) {
	return p.reader.Read(b)
}

func (p *pipeBackend) Write(b []byte) (int, error) {
	return p.stdin.Write(bytes.ReplaceAll(b, []byte("\r"), []byte("\n")))
}

func (p *pipeBackend) Resize(cols, rows int) error {
	return nil
}

func (p *pipeBackend) Wait() (int, error) {
	err := p.cmd.Wait()
	if err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok {
			return exitErr.ExitCode(), err
		}
		return -1, err
	}
	return 0, nil
}

func (p *pipeBackend) Close() error {
	_ = p.stdin.Close()
	if p.cmd.Process != nil {
		return p.cmd.Process.Kill()
	}
	return nil
}
